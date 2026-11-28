import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { parseColombia, getColombiaDateStr } from "@/lib/utils"
import { maskName } from "@/lib/mask"

export const dynamic = "force-dynamic"


export async function GET() {
  const today = getColombiaDateStr(new Date())

  // Find primary barber (user with role BARBER)
  const primaryBarber = await prisma.user.findFirst({
    where: { role: "BARBER" },
  })
  const primaryBarberId = primaryBarber?.id

  const appointments = await prisma.appointment.findMany({
    where: {
      date: {
        gte: parseColombia(today + "T00:00:00"),
        lt: parseColombia(today + "T23:59:59"),
      },
      status: { in: ["PENDING", "CONFIRMED", "COMPLETED"] },
      ...(primaryBarberId ? { barberId: primaryBarberId } : {}),
    },
    include: {
      user: { select: { name: true } },
      service: { select: { name: true, duration: true } },
      barber: { select: { name: true, barberSettings: { select: { shopName: true } } } },
    },
    orderBy: { date: "asc" },
  })

  const shopName = appointments[0]?.barber?.barberSettings?.shopName || "Mi Barbería"

  return NextResponse.json(
    {
      shopName,
      appointments: appointments.map((apt) => ({
        id: apt.id,
        clientName: maskName(apt.user.name),
        serviceName: apt.service.name,
        duration: apt.service.duration,
        date: apt.date,
        status: apt.status,
      })),
      updatedAt: new Date().toISOString(),
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
      },
    }
  )
}
