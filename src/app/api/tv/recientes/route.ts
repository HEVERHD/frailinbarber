import { NextRequest, NextResponse } from "next/server"
import { timingSafeEqual, createHash } from "crypto"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { maskName } from "@/lib/mask"

/**
 * Citas creadas hace poco (de cualquier fecha), para el TV de la barbería: el TV pregunta cada ~20 s con
 * ?since=<ISO> y muestra "Nueva cita" apenas alguien agenda, aunque sea para otro día.
 *
 * Solo lectura y con lo mínimo: nombre recortado ("Carlos M."), servicio, fecha y hora de la cita.
 * Protegido con un token de dispositivo (Authorization: Bearer ...) que vive en la variable de entorno
 * TV_API_TOKEN del servidor y en el TV; nunca en el repositorio. Sin la variable, el endpoint no existe (404).
 */

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const MAX_LOOKBACK_MS = 24 * 60 * 60 * 1000
const DEFAULT_LOOKBACK_MS = 10 * 60 * 1000
const LIMIT = 20

/** Errores en formato RFC 9457 (application/problem+json), sin detalles internos. */
function problem(status: number, title: string, extraHeaders: Record<string, string> = {}) {
  return NextResponse.json(
    { type: "about:blank", title, status },
    { status, headers: { "Content-Type": "application/problem+json", "Cache-Control": "no-store", ...extraHeaders } }
  )
}

/** Compara en tiempo constante (hash primero, para que las longitudes distintas no se noten). */
function sameToken(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest()
  const b = createHash("sha256").update(expected).digest()
  return timingSafeEqual(a, b)
}

// Límite simple por IP: 30 peticiones por minuto. En serverless vive por instancia, así que es un freno
// básico contra abuso, no una cuota exacta.
const hits = new Map<string, { count: number; resetAt: number }>()
function rateLimited(ip: string): number {
  const now = Date.now()
  const h = hits.get(ip)
  if (!h || h.resetAt < now) {
    hits.set(ip, { count: 1, resetAt: now + 60_000 })
    if (hits.size > 1000) hits.clear()
    return 0
  }
  h.count++
  return h.count > 30 ? Math.ceil((h.resetAt - now) / 1000) : 0
}

const querySchema = z.object({
  since: z.string().datetime({ offset: true }).optional(),
})

export async function GET(req: NextRequest) {
  const expected = process.env.TV_API_TOKEN
  if (!expected || expected.length < 32) return problem(404, "Not Found")

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  const wait = rateLimited(ip)
  if (wait > 0) return problem(429, "Too Many Requests", { "Retry-After": String(wait) })

  const auth = req.headers.get("authorization") || ""
  if (!auth.startsWith("Bearer ")) return problem(401, "Unauthorized", { "WWW-Authenticate": "Bearer" })
  if (!sameToken(auth.slice(7).trim(), expected)) return problem(403, "Forbidden")

  const parsed = querySchema.safeParse({ since: req.nextUrl.searchParams.get("since") ?? undefined })
  if (!parsed.success) return problem(400, "Bad Request")

  const now = Date.now()
  let since = parsed.data.since ? new Date(parsed.data.since).getTime() : now - DEFAULT_LOOKBACK_MS
  since = Math.max(since, now - MAX_LOOKBACK_MS)

  const appointments = await prisma.appointment.findMany({
    where: {
      createdAt: { gte: new Date(since) },
      status: { in: ["PENDING", "CONFIRMED"] },
    },
    select: {
      id: true,
      date: true,
      createdAt: true,
      user: { select: { name: true } },
      service: { select: { name: true } },
    },
    orderBy: { createdAt: "asc" },
    take: LIMIT,
  })

  return NextResponse.json(
    {
      appointments: appointments.map((a) => ({
        id: a.id,
        clientName: maskName(a.user.name),
        serviceName: a.service.name,
        date: a.date,
        createdAt: a.createdAt,
      })),
      now: new Date(now).toISOString(),
    },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache" } }
  )
}
