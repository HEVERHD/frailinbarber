"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import Image from "next/image"
import Link from "next/link"
import SeasonalBanner from "@/components/SeasonalBanner"
import SeasonalDecorations from "@/components/SeasonalDecorations"
import { useSeason } from "@/lib/season"
import BookingScene3D from "@/components/booking/BookingScene3D"
import { toolForService, type ToolKind } from "@/lib/three-tools"
import {
  ArrowLeft,
  Clock,
  Scissors,
  CaretLeft as ChevronLeft,
  CaretRight as ChevronRight,
  DeviceMobile as Smartphone,
  X,
  CalendarX,
  ClockCountdown,
} from "@phosphor-icons/react"

type Barber = {
  id: string
  name: string | null
  image: string | null
  avatarUrl: string | null
  specialty: string | null
}

type Service = {
  id: string
  name: string
  description: string | null
  price: number
  duration: number
}

type Step = "barber" | "service" | "datetime" | "info" | "confirm"

// ── Week helpers ──────────────────────────────────────────────
function getWeekStart(date: Date): Date {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  return d
}

function getWeekDays(weekStart: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart)
    d.setDate(d.getDate() + i)
    return d
  })
}

const COL_TZ = "America/Bogota"

function toLocalDateStr(date: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: COL_TZ }).format(date)
}

function formatTime(slot: string): string {
  const [h, m] = slot.split(":").map(Number)
  const period = h >= 12 ? "PM" : "AM"
  const hour = h % 12 || 12
  return `${hour}:${m.toString().padStart(2, "0")} ${period}`
}

const DAY_LABELS = ["L", "M", "M", "J", "V", "S", "D"]

// Tarjetas que se inclinan hacia el dedo / cursor (CSS 3D, sin three.js).
// Written straight to the element's style so it doesn't re-render the page.
const resetTilt = (e: React.PointerEvent<HTMLElement>) => { e.currentTarget.style.transform = "" }
const tiltHandlers = {
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const r = e.currentTarget.getBoundingClientRect()
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1
    const ny = ((e.clientY - r.top) / r.height) * 2 - 1
    const pressed = e.buttons > 0 || e.pointerType === "touch"
    e.currentTarget.style.transform =
      `perspective(700px) rotateX(${(-ny * 5).toFixed(2)}deg) rotateY(${(nx * 7).toFixed(2)}deg) scale(${pressed ? 0.985 : 1.01})`
  },
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => tiltHandlers.onPointerMove(e),
  onPointerLeave: resetTilt,
  onPointerUp: resetTilt,
  onPointerCancel: resetTilt,
}

const BOOKING_3D_STYLES = `
  .bk-tilt { transform-style: preserve-3d; will-change: transform; transition: transform 0.18s ease-out, background-color 0.2s, border-color 0.2s; }
  @keyframes bk-step-in {
    from { opacity: 0; transform: perspective(1000px) rotateY(-24deg) translateX(28px) translateZ(-40px); }
    to   { opacity: 1; transform: none; }
  }
  .bk-step-in { animation: bk-step-in 0.45s cubic-bezier(0.2, 0.8, 0.2, 1) both; transform-origin: 0% 50%; }
  @media (prefers-reduced-motion: reduce) {
    .bk-step-in { animation: none; }
    .bk-tilt { transition: none; }
  }
`

// fetch → JSON, but a 4xx/5xx (or an empty body) is an error instead of a crash in .json()
const jsonOrThrow = (r: Response) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))

export default function BookingPage() {
  const router = useRouter()
  const season = useSeason()
  const isXmas = season === "navidad" || season === "anoNuevo"
  const [step, setStep] = useState<Step>("barber")
  const [barbers, setBarbers] = useState<Barber[]>([])
  const [selectedBarber, setSelectedBarber] = useState<Barber | null>(null)
  const [services, setServices] = useState<Service[]>([])
  const [servicesLoading, setServicesLoading] = useState(true)
  const [selectedService, setSelectedService] = useState<Service | null>(null)
  // 3D scene: the picked service's tool flies to the front
  const [focusTool, setFocusTool] = useState<ToolKind | null>(null)
  const [selectedDate, setSelectedDate] = useState("")
  const [selectedTime, setSelectedTime] = useState("")
  const [slots, setSlots] = useState<string[]>([])
  const [dayOff, setDayOff] = useState(false)
  const [loading, setLoading] = useState(false)
  const [clientName, setClientName] = useState("")
  const [clientPhone, setClientPhone] = useState("")
  const [clientEmail, setClientEmail] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")
  // Network/server failure loading barbers, services or slots → show retry card
  const [loadError, setLoadError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [nameSuggestions, setNameSuggestions] = useState<{ name: string; phone: string }[]>([])
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [showWaitlist, setShowWaitlist] = useState(false)
  const [waitlistName, setWaitlistName] = useState("")
  const [waitlistPhone, setWaitlistPhone] = useState("")
  const [waitlistSubmitting, setWaitlistSubmitting] = useState(false)
  const [waitlistDone, setWaitlistDone] = useState(false)
  const [weekStart, setWeekStart] = useState(() => getWeekStart(new Date()))
  const [shopName, setShopName] = useState("Mi Barbería")
  const [hasSavedClient, setHasSavedClient] = useState(false)
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null)
  const [showPwaModal, setShowPwaModal] = useState(false)
  const [isIos, setIsIos] = useState(false)
  const [weekAvailability, setWeekAvailability] = useState<Record<string, "available" | "partial" | "full" | "off">>({})
  const [loadingAvailability, setLoadingAvailability] = useState(false)
  const [dateManuallyPicked, setDateManuallyPicked] = useState(false)

  // ── Saved client info (localStorage) ──────────────────────
  useEffect(() => {
    try {
      const saved = localStorage.getItem("barber_client")
      if (saved) {
        const { name, phone, email } = JSON.parse(saved)
        if (name) { setClientName(name); setHasSavedClient(true) }
        if (phone) setClientPhone(phone)
        if (email) setClientEmail(email)
      }
    } catch {}
  }, [])

  // ── PWA install prompt ─────────────────────────────────────
  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone
    if (standalone) return

    const dismissed = localStorage.getItem("pwa_dismissed")
    if (dismissed && Date.now() - parseInt(dismissed) < 7 * 24 * 60 * 60 * 1000) return

    const ios = /iphone|ipad|ipod/.test(navigator.userAgent.toLowerCase())
    setIsIos(ios)

    if (ios) {
      // iOS Safari: no hay beforeinstallprompt, mostrar tutorial después de un delay
      const timer = setTimeout(() => setShowPwaModal(true), 4000)
      return () => clearTimeout(timer)
    } else {
      // Android / Desktop Chrome-Edge: esperar el evento nativo
      const handler = (e: Event) => {
        e.preventDefault()
        setDeferredPrompt(e)
        setShowPwaModal(true)
      }
      window.addEventListener("beforeinstallprompt", handler)
      // Ocultar el modal si el usuario ya instaló la app
      const onInstalled = () => {
        setShowPwaModal(false)
        setDeferredPrompt(null)
        localStorage.setItem("pwa_dismissed", Date.now().toString())
      }
      window.addEventListener("appinstalled", onInstalled)
      return () => {
        window.removeEventListener("beforeinstallprompt", handler)
        window.removeEventListener("appinstalled", onInstalled)
      }
    }
  }, [])

  // ── Data fetching ──────────────────────────────────────────
  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((s) => { if (s?.shopName) setShopName(s.shopName) })
      .catch(() => {})
  }, [])

  useEffect(() => {
    fetch("/api/barbers")
      .then(jsonOrThrow)
      .then((data: Barber[]) => {
        setBarbers(data)
        if (data.length === 1) {
          setSelectedBarber(data[0])
          setStep("service")
        }
      })
      .catch(() => setLoadError(true))
  }, [reloadKey])

  useEffect(() => {
    if (step === "service" && services.length === 0) {
      fetch("/api/services")
        .then(jsonOrThrow)
        .then(setServices)
        .catch(() => setLoadError(true))
        .finally(() => setServicesLoading(false))
    }
  }, [step, services.length, reloadKey])

  // Auto-select today when entering the datetime step (so slots load immediately)
  useEffect(() => {
    if (step === "datetime" && !selectedDate) {
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      setSelectedDate(toLocalDateStr(today))
    }
  }, [step, selectedDate])

  // Fetch week availability whenever week or service/barber changes
  useEffect(() => {
    if (step !== "datetime" || !selectedService || !selectedBarber) return
    const days = getWeekDays(weekStart)
    const startDate = toLocalDateStr(days[0])
    const endDate = toLocalDateStr(days[6])
    setLoadingAvailability(true)
    fetch(`/api/appointments/week-availability?startDate=${startDate}&endDate=${endDate}&serviceId=${selectedService.id}&barberId=${selectedBarber.id}`)
      .then((r) => r.json())
      .then((data) => setWeekAvailability((prev) => ({ ...prev, ...data })))
      .catch(() => {})
      .finally(() => setLoadingAvailability(false))
  }, [step, weekStart, selectedService?.id, selectedBarber?.id])

  // If today (auto-selected) turns out to have no openings, jump to the first
  // available day this week instead of leaving the visitor stuck on a dead end
  useEffect(() => {
    if (dateManuallyPicked || loadingAvailability) return
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const todayDateStr = toLocalDateStr(today)
    if (selectedDate !== todayDateStr) return
    if (getWeekStart(today).getTime() !== weekStart.getTime()) return
    const todayStatus = weekAvailability[todayDateStr]
    if (todayStatus !== "full" && todayStatus !== "off") return
    const nextAvailable = getWeekDays(weekStart)
      .map(toLocalDateStr)
      .find(
        (dateStr) =>
          dateStr > todayDateStr &&
          (weekAvailability[dateStr] === "available" || weekAvailability[dateStr] === "partial")
      )
    if (nextAvailable) setSelectedDate(nextAvailable)
  }, [weekAvailability, dateManuallyPicked, loadingAvailability, selectedDate, weekStart])

  useEffect(() => {
    if (selectedDate && selectedService && selectedBarber) {
      setLoading(true)
      setSlots([])
      setDayOff(false)
      fetch(`/api/appointments/slots?date=${selectedDate}&serviceId=${selectedService.id}&barberId=${selectedBarber.id}`)
        .then(jsonOrThrow)
        .then((data) => {
          const allSlots: { time: string; available: boolean }[] = data.slots ?? []
          setSlots(allSlots.filter((s) => s.available).map((s) => s.time))
          setDayOff(data.dayOff ?? false)
        })
        .catch(() => setLoadError(true))
        .finally(() => setLoading(false))
    }
  }, [selectedDate, selectedService, selectedBarber, reloadKey])


  const retryLoad = () => {
    setLoadError(false)
    setServicesLoading(true)
    setReloadKey((k) => k + 1)
  }

  // ── Handlers ───────────────────────────────────────────────
  const handleSubmit = async () => {
    if (!selectedService || !selectedDate || !selectedTime || !clientName || !clientPhone || !selectedBarber) return
    setSubmitting(true)
    const res = await fetch("/api/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        serviceId: selectedService.id,
        barberId: selectedBarber.id,
        date: `${selectedDate}T${selectedTime}:00`,
        clientName,
        phone: clientPhone,
        email: clientEmail,
        bookedBy: "CLIENT",
      }),
    })
    if (res.ok) {
      const params = new URLSearchParams({
        service: selectedService.name,
        date: selectedDate,
        time: selectedTime,
        duration: selectedService.duration.toString(),
        price: selectedService.price.toString(),
        name: clientName,
        barber: selectedBarber.name || "",
        barberImage: selectedBarber.avatarUrl || selectedBarber.image || "",
      })
      localStorage.setItem("barber_client", JSON.stringify({ name: clientName, phone: clientPhone, email: clientEmail }))
      router.push(`/booking/confirm?${params.toString()}`)
    } else {
      const data = await res.json()
      setError(data.error || "Error al agendar la cita")
    }
    setSubmitting(false)
  }

  const handleWaitlistSubmit = async () => {
    if (!waitlistName || !waitlistPhone || !selectedService || !selectedDate) return
    setWaitlistSubmitting(true)
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: selectedDate, name: waitlistName, phone: waitlistPhone, serviceId: selectedService.id }),
      })
      if (res.ok) {
        setWaitlistDone(true)
      } else {
        const data = await res.json()
        setError(data.error || "Error al unirse a la lista")
      }
    } catch {
      setError("Error de conexión")
    } finally {
      setWaitlistSubmitting(false)
    }
  }

  useEffect(() => {
    if (clientName.length >= 1) {
      fetch(`/api/search-client?q=${encodeURIComponent(clientName)}`)
        .then((r) => r.json())
        .then((clients: { name: string; phone: string }[]) => {
          setNameSuggestions(clients)
          setShowSuggestions(clients.length > 0)
        })
    } else {
      setNameSuggestions([])
      setShowSuggestions(false)
    }
  }, [clientName])

  // ── Week navigation ────────────────────────────────────────
  const todayLocal = new Date()
  todayLocal.setHours(0, 0, 0, 0)
  const todayStr = toLocalDateStr(todayLocal)
  const currentWeekStart = getWeekStart(todayLocal)
  const weekDays = getWeekDays(weekStart)
  // The week can span two months (e.g. Nov 30 – Dec 6): name both
  const monthName = (d: Date) => {
    const m = d.toLocaleDateString("es-ES", { month: "long" })
    return m.charAt(0).toUpperCase() + m.slice(1)
  }
  const firstDay = weekDays[0]
  const lastDay = weekDays[weekDays.length - 1]
  const monthLabel =
    firstDay.getMonth() === lastDay.getMonth()
      ? `${monthName(firstDay)} ${firstDay.getFullYear()}`
      : firstDay.getFullYear() === lastDay.getFullYear()
        ? `${monthName(firstDay)} – ${monthName(lastDay)} ${lastDay.getFullYear()}`
        : `${monthName(firstDay)} ${firstDay.getFullYear()} – ${monthName(lastDay)} ${lastDay.getFullYear()}`

  const handleDateSelect = (date: Date) => {
    const d = new Date(date)
    d.setHours(0, 0, 0, 0)
    if (d.getTime() < todayLocal.getTime()) return
    setDateManuallyPicked(true)
    setSelectedDate(toLocalDateStr(d))
    setSelectedTime("")
  }

  const prevWeek = () => {
    const prev = new Date(weekStart)
    prev.setDate(prev.getDate() - 7)
    if (prev.getTime() >= currentWeekStart.getTime()) setWeekStart(prev)
  }

  const nextWeek = () => {
    const next = new Date(weekStart)
    next.setDate(next.getDate() + 7)
    setWeekStart(next)
  }

  const clearSavedClient = () => {
    localStorage.removeItem("barber_client")
    setHasSavedClient(false)
    setClientName("")
    setClientPhone("")
    setClientEmail("")
  }

  const handlePwaInstall = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt()
      await deferredPrompt.userChoice
      setDeferredPrompt(null)
    }
    setShowPwaModal(false)
    localStorage.setItem("pwa_dismissed", Date.now().toString())
  }

  const dismissPwa = () => {
    setShowPwaModal(false)
    localStorage.setItem("pwa_dismissed", Date.now().toString())
  }

  const formatPrice = (price: number) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0 }).format(price)

  const progressSteps: Step[] = ["barber", "service", "datetime", "info"]
  const visibleProgressSteps = barbers.length <= 1 ? progressSteps.filter((s) => s !== "barber") : progressSteps
  const allSteps: Step[] =
    barbers.length <= 1
      ? ["service", "datetime", "info", "confirm"]
      : ["barber", "service", "datetime", "info", "confirm"]

  // ── Input styles ───────────────────────────────────────────
  // text-base (16px) — below that, iOS Safari auto-zooms the page on focus
  const inputCls = "w-full p-3.5 bg-[#000d20] border border-[#F5C842]/15 rounded-xl text-white placeholder-white/25 focus:border-[#e84118] focus:outline-none transition text-base"

  // ── Render ─────────────────────────────────────────────────
  return (
    <div className="min-h-screen text-white">
      {/* ── Seasonal banner y decoraciones ── */}
      <SeasonalBanner />
      <SeasonalDecorations />
      <style>{BOOKING_3D_STYLES}</style>
      {/* Escena 3D detrás del flujo (solo equipos capaces) */}
      <BookingScene3D
        stage={step}
        focusTool={focusTool}
        time={selectedTime || null}
        festive={isXmas}
      />
      {/* PWA install modal */}
      {showPwaModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-[#111] border border-white/10 rounded-2xl p-6 shadow-2xl mb-4 animate-in slide-in-from-bottom-4 duration-300">
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-[#e84118]/15 rounded-xl flex items-center justify-center">
                  <Smartphone weight="duotone" size={22} className="text-[#e84118]" />
                </div>
                <div>
                  <p className="font-bold text-white text-sm">Instala la app</p>
                  <p className="text-xs text-white/40">Agenda más rápido la próxima vez</p>
                </div>
              </div>
              <button onClick={dismissPwa} className="p-1.5 text-white/30 hover:text-white transition">
                <X weight="duotone" size={16} />
              </button>
            </div>

            {isIos ? (
              <div className="bg-white/5 rounded-xl p-4 mb-4 space-y-2.5">
                <p className="text-xs text-white/50 font-medium mb-3">Sigue estos pasos en Safari:</p>
                <div className="flex items-center gap-3 text-xs text-white/50">
                  <span className="w-6 h-6 bg-[#e84118]/20 rounded-full flex items-center justify-center text-[#e84118] font-bold flex-shrink-0 text-[11px]">1</span>
                  <span>Toca el botón <span className="font-bold text-white/70">Compartir</span> <span className="text-white/30">(cuadro con flecha ↑)</span></span>
                </div>
                <div className="flex items-center gap-3 text-xs text-white/50">
                  <span className="w-6 h-6 bg-[#e84118]/20 rounded-full flex items-center justify-center text-[#e84118] font-bold flex-shrink-0 text-[11px]">2</span>
                  <span>Selecciona <span className="font-bold text-white/70">"Añadir a pantalla de inicio"</span></span>
                </div>
                <div className="flex items-center gap-3 text-xs text-white/50">
                  <span className="w-6 h-6 bg-[#e84118]/20 rounded-full flex items-center justify-center text-[#e84118] font-bold flex-shrink-0 text-[11px]">3</span>
                  <span>Pulsa <span className="font-bold text-white/70">Añadir</span> en la esquina superior derecha</span>
                </div>
              </div>
            ) : (
              <button
                onClick={handlePwaInstall}
                className="w-full py-3.5 rounded-xl bg-[#e84118] text-white font-bold text-sm hover:bg-[#c0392b] active:scale-95 transition-all mb-3 flex items-center justify-center gap-2"
              >
                <Smartphone weight="duotone" size={16} />
                Instalar app gratis
              </button>
            )}

            <button onClick={dismissPwa} className="w-full py-2.5 rounded-xl text-xs text-white/30 hover:text-white/50 transition">
              Ahora no
            </button>
          </div>
        </div>
      )}
      {/* Fiestas background — dark navy night sky */}
      <div className="fixed inset-0 z-0">
        <Image
          src="/barberia.jpg"
          alt=""
          fill
          className="object-cover scale-105"
          style={{ opacity: 0.45, filter: "blur(2px) saturate(0.85) brightness(0.8)" }}
          priority
        />
        {/* Dark navy overlay — perfect for night fireworks */}
        <div className="absolute inset-0 bg-[#000a1a]/78" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#001030]/55 via-transparent to-[#000a1a]/65" />
      </div>

      {/* Ambient glow — gold top; bottom is blue, or red + pine green in Navidad */}
      <div className="fixed top-0 left-1/2 -translate-x-1/2 w-[500px] h-[300px] bg-[#F5C842]/8 rounded-full blur-[120px] pointer-events-none z-10" />
      {isXmas ? (
        <>
          <div className="fixed bottom-0 left-0 w-[320px] h-[240px] bg-[#b91c1c]/12 rounded-full blur-[100px] pointer-events-none z-10" />
          <div className="fixed bottom-0 right-0 w-[320px] h-[240px] bg-[#15803d]/12 rounded-full blur-[100px] pointer-events-none z-10" />
        </>
      ) : (
        <div className="fixed bottom-0 right-1/4 w-[300px] h-[200px] bg-[#3B82F6]/6 rounded-full blur-[100px] pointer-events-none z-10" />
      )}

      {/* Extra top padding to clear the fixed seasonal banner (32px) */}
      <div className="relative z-10 max-w-md mx-auto px-4 pt-[72px] pb-20">

        {/* Header */}
        <div className="flex items-center justify-between mb-10">
          <Link href="/" className="flex items-center gap-1.5 text-white/60 hover:text-white transition text-sm">
            <ArrowLeft weight="duotone" size={15} />
            <span>Inicio</span>
          </Link>
          <div className="flex items-center gap-2.5">
            <Image src="/logo2.png" alt="Barbería" width={28} height={28} />
            <span className="font-black text-base tracking-wide">
              {shopName}
            </span>
          </div>
          <div className="w-16" />
        </div>

        {/* Progress */}
        {(() => {
          const stepLabels: Record<string, string> = { barber: "Barbero", service: "Servicio", datetime: "Horario", info: "Datos" }
          return (
            <div className="flex items-center justify-center gap-4 mb-10">
              {visibleProgressSteps.map((s, idx) => {
                const currentIdx = allSteps.indexOf(step)
                const sIdx = allSteps.indexOf(s)
                const active = currentIdx >= sIdx
                const isCurrent = step === s
                return (
                  <div key={s} className="flex flex-col items-center gap-1.5">
                    <div className={`rounded-full transition-all duration-500 ${active ? "h-1.5 w-8 bg-[#e84118]" : "h-1.5 w-5 bg-white/10"}`} />
                    <span className={`text-[9px] font-semibold uppercase tracking-widest transition-colors duration-300 ${isCurrent ? "text-[#e84118]" : active ? "text-white/60" : "text-white/35"}`}>
                      {stepLabels[s] ?? ""}
                    </span>
                  </div>
                )
              })}
            </div>
          )
        })()}

        {/* ── Error de carga con reintento ── */}
        {loadError && (
          <div className="mb-8 rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-center">
            <p className="font-bold text-white mb-1">No pudimos cargar la información</p>
            <p className="text-sm text-white/60 mb-4">Revisa tu conexión e inténtalo de nuevo.</p>
            <button
              onClick={retryLoad}
              className="px-5 py-2.5 rounded-xl bg-[#e84118] text-white text-sm font-bold hover:bg-[#c0392b] transition"
            >
              Reintentar
            </button>
          </div>
        )}

        {/* ── Step: Barber ── */}
        {step === "barber" && (
          <div className="bk-step-in">
            <div className="mb-8">
              <p className="text-xs font-bold text-[#e84118] tracking-[0.2em] uppercase mb-2">Paso 1</p>
              <h2 className="text-2xl font-black">Elige tu barbero</h2>
            </div>
            <div className="space-y-3">
              {barbers.map((barber) => (
                <button
                  key={barber.id}
                  onClick={() => { setSelectedBarber(barber); setStep("service") }}
                  {...tiltHandlers}
                  className="bk-tilt w-full text-left p-4 rounded-2xl border border-[#F5C842]/12 bg-[#000d20] hover:border-[#e84118]/60 hover:bg-[#e84118]/5 transition-all group"
                >
                  <div className="flex items-center gap-4">
                    <div className="relative w-14 h-14 rounded-full overflow-hidden bg-white/5 flex-shrink-0 ring-2 ring-white/5 group-hover:ring-[#e84118]/30 transition">
                      {barber.avatarUrl || barber.image ? (
                        <Image src={barber.avatarUrl || barber.image || ""} alt={barber.name || ""} fill className="object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-xl font-black text-[#e84118]">
                          {(barber.name || "B").charAt(0).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div>
                      <p className="font-bold text-white text-lg">{barber.name || "Barbero"}</p>
                      {barber.specialty && <p className="text-sm text-white/40 mt-0.5">{barber.specialty}</p>}
                    </div>
                    <div className="ml-auto w-8 h-8 rounded-full bg-white/5 group-hover:bg-[#e84118] flex items-center justify-center transition-all">
                      <ChevronRight weight="duotone" size={14} className="text-white/40 group-hover:text-white transition" />
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ── Step: Service ── */}
        {step === "service" && (
          <div className="bk-step-in">
            <div className="mb-8">
              <p className="text-xs font-bold text-[#e84118] tracking-[0.2em] uppercase mb-2">
                {barbers.length > 1 ? "Paso 2" : "Paso 1"}
              </p>
              <h2 className="text-2xl font-black">Elige tu servicio</h2>
            </div>
            <div className="space-y-3">
              {servicesLoading && services.length === 0 ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="p-5 rounded-2xl border border-[#F5C842]/8 bg-[#000d20] animate-pulse">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 space-y-2.5">
                        <div className="h-4 w-32 bg-white/10 rounded" />
                        <div className="h-3 w-44 bg-white/5 rounded" />
                        <div className="h-3 w-16 bg-white/5 rounded" />
                      </div>
                      <div className="h-5 w-14 bg-white/10 rounded" />
                    </div>
                  </div>
                ))
              ) : services.map((service) => (
                <button
                  key={service.id}
                  onClick={() => { setSelectedService(service); setFocusTool(toolForService(service.name)); setStep("datetime") }}
                  {...tiltHandlers}
                  className="bk-tilt w-full text-left p-5 rounded-2xl border border-[#F5C842]/12 bg-[#000d20] hover:border-[#e84118]/60 hover:bg-[#e84118]/5 transition-all duration-200 group relative overflow-hidden"
                >
                  {/* left accent bar */}
                  <div className="absolute left-0 top-3 bottom-3 w-0.5 rounded-full bg-[#e84118]/0 group-hover:bg-[#e84118]/60 transition-all duration-300" />
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-0.5">
                        <Scissors weight="duotone" size={16} className="text-[#e84118]/70 group-hover:text-[#e84118] transition-colors flex-shrink-0" />
                        <p className="font-bold text-white text-base">{service.name}</p>
                      </div>
                      {service.description && (
                        <p className="text-sm text-white/40 mt-1 pl-5">{service.description}</p>
                      )}
                      <div className="flex items-center gap-1.5 mt-2.5 pl-5">
                        <Clock weight="duotone" size={12} className="text-white/45" />
                        <span className="text-xs text-white/55">{service.duration} min</span>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span className="font-black text-[#e84118] text-lg">{formatPrice(service.price)}</span>
                      <span className="text-[10px] text-white/0 group-hover:text-white/30 transition-colors duration-200 flex items-center gap-0.5">
                        Elegir <ChevronRight weight="duotone" size={10} />
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
            {barbers.length > 1 && (
              <button onClick={() => setStep("barber")} className="w-full mt-5 py-3.5 rounded-xl border border-white/12 text-white/50 hover:text-white hover:border-white/20 transition text-sm font-medium flex items-center justify-center gap-2">
                <ArrowLeft weight="duotone" size={14} /> Atrás
              </button>
            )}
          </div>
        )}

        {/* ── Step: Date + Time ── */}
        {step === "datetime" && (
          <div className="bk-step-in">
            <div className="mb-8">
              <p className="text-xs font-bold text-[#e84118] tracking-[0.2em] uppercase mb-2">
                {barbers.length > 1 ? "Paso 3" : "Paso 2"}
              </p>
              <h2 className="text-2xl font-black">Fecha y hora</h2>
            </div>

            {/* Month nav */}
            <div className="flex items-center justify-between mb-4">
              <button
                onClick={prevWeek}
                disabled={weekStart.getTime() <= currentWeekStart.getTime()}
                className="w-9 h-9 flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-20 transition"
              >
                <ChevronLeft weight="duotone" size={16} />
              </button>
              <span className="text-sm font-semibold text-white/85">{monthLabel}</span>
              <button onClick={nextWeek} className="w-9 h-9 flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 transition">
                <ChevronRight weight="duotone" size={16} />
              </button>
            </div>

            {/* Week strip */}
            <div className="grid grid-cols-7 gap-1.5 mb-3">
              {weekDays.map((day, i) => {
                const dateStr = toLocalDateStr(day)
                const isPast = day.getTime() < todayLocal.getTime()
                const isToday = dateStr === todayStr
                const isSelected = dateStr === selectedDate
                const avail = weekAvailability[dateStr]
                const isOff = avail === "off"
                const isDisabled = isPast || isOff
                return (
                  <div key={i} className="flex flex-col items-center gap-1">
                    <span className="text-[11px] font-bold text-white/65 uppercase">{DAY_LABELS[i]}</span>
                    <button
                      onClick={() => handleDateSelect(day)}
                      disabled={isDisabled}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center text-sm font-bold transition select-none
                        ${isSelected
                          ? "bg-[#e84118] text-white shadow-lg shadow-[#e84118]/30"
                          : isDisabled
                          ? "text-white/30 cursor-not-allowed"
                          : isToday
                          ? "bg-white/8 text-white ring-1 ring-white/20"
                          : "text-white/90 bg-white/5 hover:bg-white/10 hover:text-white"
                        }`}
                    >
                      {day.getDate()}
                    </button>
                    {/* Availability dot */}
                    <div className="h-1.5 flex items-center justify-center">
                      {!isPast && (
                        loadingAvailability ? (
                          <span className="w-1 h-1 rounded-full bg-white/10 animate-pulse" />
                        ) : avail === "available" ? (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        ) : avail === "partial" ? (
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                        ) : avail === "full" ? (
                          <span className="w-1.5 h-1.5 rounded-full bg-white/20" />
                        ) : null
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Legend */}
            <div className="flex items-center justify-end gap-3 mb-5 text-[11px] text-white/60">
              <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" /> Disponible</span>
              <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block" /> Pocas horas</span>
              <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-white/20 inline-block" /> Completo</span>
            </div>

            {/* Divider */}
            <div className="border-t border-white/5 mb-5" />

            {/* Availability badge */}
            {selectedDate && !loading && !dayOff && slots.length > 0 && (
              <div className={`inline-flex items-center gap-2 text-xs font-bold px-3 py-1.5 rounded-full mb-4 border ${
                slots.length <= 2
                  ? "bg-red-500/12 text-red-400 border-red-500/20"
                  : slots.length <= 5
                  ? "bg-amber-400/12 text-amber-400 border-amber-400/20"
                  : "bg-emerald-400/12 text-emerald-400 border-emerald-400/20"
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full inline-block ${
                  slots.length <= 2 ? "bg-red-400" : slots.length <= 5 ? "bg-amber-400" : "bg-emerald-400"
                }`} />
                {slots.length <= 2
                  ? `¡Solo ${slots.length} ${slots.length === 1 ? "horario" : "horarios"} disponible${slots.length === 1 ? "" : "s"}!`
                  : `${slots.length} horarios disponibles`}
              </div>
            )}

            {/* Time slots */}
            {!selectedDate ? (
              <p className="text-center text-white/55 text-sm py-8">Selecciona un día para ver los horarios</p>
            ) : loading ? (
              <div className="space-y-5">
                {[0, 1].map((g) => (
                  <div key={g}>
                    <div className="h-2.5 w-16 bg-white/5 rounded mb-2.5 animate-pulse" />
                    <div className="grid grid-cols-4 gap-2">
                      {Array.from({ length: 8 }).map((_, i) => (
                        <div key={i} className="h-10 rounded-xl bg-white/5 animate-pulse" style={{ animationDelay: `${(g * 8 + i) * 40}ms` }} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : dayOff ? (
              <div className="text-center py-8">
                <div className="w-12 h-12 rounded-2xl bg-white/5 flex items-center justify-center mx-auto mb-3">
                  <CalendarX weight="duotone" size={22} className="text-white/30" />
                </div>
                <p className="text-white/50 font-medium">Este día no hay servicio</p>
                <p className="text-sm text-white/50 mt-1">Elige otra fecha</p>
              </div>
            ) : slots.length === 0 ? (
              <div className="text-center py-4">
                <div className="w-12 h-12 rounded-2xl bg-white/5 flex items-center justify-center mx-auto mb-3">
                  <ClockCountdown weight="duotone" size={22} className="text-white/30" />
                </div>
                <p className="text-white/40 mb-4 text-sm">No hay horarios disponibles para este día</p>
                {waitlistDone ? (
                  <div className="bg-emerald-900/20 border border-emerald-500/20 rounded-xl p-4">
                    <p className="text-emerald-400 font-medium text-sm">Te avisamos si se abre un horario ✓</p>
                  </div>
                ) : showWaitlist ? (
                  <div className="text-left space-y-3">
                    <p className="text-sm text-white/50 font-medium mb-3">Lista de espera</p>
                    <input type="text" placeholder="Tu nombre" value={waitlistName} onChange={(e) => setWaitlistName(e.target.value)} className={inputCls} />
                    <input type="tel" placeholder="+57 3001234567" value={waitlistPhone} onChange={(e) => setWaitlistPhone(e.target.value)} className={inputCls} />
                    <div className="flex gap-3">
                      <button onClick={() => setShowWaitlist(false)} className="flex-1 py-3 rounded-xl border border-white/12 text-white/50 hover:text-white transition text-sm">Cancelar</button>
                      <button onClick={handleWaitlistSubmit} disabled={waitlistSubmitting || !waitlistName || !waitlistPhone} className="flex-1 py-3 rounded-xl bg-[#e84118] text-white font-medium hover:bg-[#c0392b] transition disabled:opacity-50 text-sm">
                        {waitlistSubmitting ? "Enviando..." : "Avisarme"}
                      </button>
                    </div>
                    {error && <p className="text-red-400 text-xs">{error}</p>}
                  </div>
                ) : (
                  <button onClick={() => setShowWaitlist(true)} className="w-full py-3.5 rounded-xl bg-[#e84118] text-white font-bold hover:bg-[#c0392b] hover:shadow-lg hover:shadow-[#e84118]/25 transition-all text-sm">
                    Unirme a lista de espera
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-5">
                {[
                  { label: "Mañana", emoji: "☀️", test: (h: number) => h < 12 },
                  { label: "Tarde",  emoji: "🌤️", test: (h: number) => h >= 12 && h < 17 },
                  { label: "Noche",  emoji: "🌙", test: (h: number) => h >= 17 },
                ]
                  .map((group) => ({ ...group, items: slots.filter((s) => group.test(parseInt(s.split(":")[0]))) }))
                  .filter((group) => group.items.length > 0)
                  .map((group) => (
                    <div key={group.label}>
                      <p className="text-[11px] font-bold text-white/65 uppercase tracking-widest mb-2.5 flex items-center gap-1.5">
                        <span>{group.emoji}</span>{group.label}
                      </p>
                      <div className="grid grid-cols-4 gap-2">
                        {group.items.map((slot) => {
                          const [h, m] = slot.split(":").map(Number)
                          const period = h >= 12 ? "PM" : "AM"
                          const hour = h % 12 || 12
                          const timeStr = `${hour}:${m.toString().padStart(2, "0")}`
                          const isSelected = selectedTime === slot
                          return (
                            <button
                              key={slot}
                              onClick={() => { setSelectedTime(slot); setTimeout(() => setStep("info"), 200) }}
                              className={`py-3 rounded-xl border transition-all duration-200 flex flex-col items-center gap-0.5 active:scale-95
                                ${isSelected
                                  ? "bg-[#e84118] border-[#e84118] text-white shadow-lg shadow-[#e84118]/30 scale-[1.04] ring-2 ring-[#e84118]/20 ring-offset-2 ring-offset-transparent"
                                  : "border-white/15 bg-[#1a1a1a] text-white hover:border-[#e84118]/60 hover:bg-[#e84118]/10"
                                }`}
                            >
                              <span className="font-bold text-[14px] leading-tight">{timeStr}</span>
                              <span className={`text-[10px] font-semibold leading-tight ${isSelected ? "text-white/80" : "text-white/55"}`}>{period}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
              </div>
            )}

            {/* Nav */}
            <div className="flex gap-3 mt-8">
              <button onClick={() => setStep("service")} className="flex-1 py-3.5 rounded-xl border border-white/12 text-white/50 hover:text-white hover:border-white/20 transition text-sm font-medium flex items-center justify-center gap-2">
                <ArrowLeft weight="duotone" size={14} /> Atrás
              </button>
            </div>
          </div>
        )}

        {/* ── Step: Info ── */}
        {step === "info" && (
          <div className="bk-step-in">
            <div className="mb-8">
              <p className="text-xs font-bold text-[#e84118] tracking-[0.2em] uppercase mb-2">
                {barbers.length > 1 ? "Paso 4" : "Paso 3"}
              </p>
              <h2 className="text-2xl font-black">Tus datos</h2>
            </div>
            {hasSavedClient && (
              <div className="flex items-center justify-between bg-[#e84118]/10 border border-[#e84118]/20 rounded-xl px-4 py-3 mb-5">
                <p className="text-xs text-[#e84118]">Recordamos tus datos</p>
                <button onClick={clearSavedClient} className="text-xs text-white/30 hover:text-white/60 transition underline underline-offset-2">
                  No soy yo
                </button>
              </div>
            )}
            <div className="space-y-4">
              <div className="relative">
                <label className="text-xs font-semibold text-white/40 uppercase tracking-wider block mb-2">Nombre *</label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  onFocus={() => nameSuggestions.length > 0 && setShowSuggestions(true)}
                  placeholder="Tu nombre completo"
                  className={inputCls}
                />
                {showSuggestions && (
                  <div className="absolute z-20 top-full left-0 right-0 mt-1.5 bg-[#1a1a1a] border border-white/12 rounded-xl shadow-2xl overflow-hidden">
                    {nameSuggestions.map((s) => (
                      <button
                        key={s.name}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => { setClientName(s.name); if (s.phone) setClientPhone(s.phone); setShowSuggestions(false) }}
                        className="w-full text-left px-4 py-3 hover:bg-white/5 transition border-b border-white/5 last:border-0 flex items-center gap-3"
                      >
                        <div className="w-7 h-7 rounded-full bg-[#e84118]/15 flex items-center justify-center text-[#e84118] font-bold text-xs flex-shrink-0">
                          {s.name[0].toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm text-white/70">{s.name}</p>
                          {s.phone && <p className="text-xs text-white/30">{s.phone}</p>}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="text-xs font-semibold text-white/40 uppercase tracking-wider block mb-2">WhatsApp *</label>
                <input type="tel" value={clientPhone} onChange={(e) => setClientPhone(e.target.value)} placeholder="+57 300 123 4567" className={inputCls} />
              </div>
              <div>
                <label className="text-xs font-semibold text-white/40 uppercase tracking-wider block mb-2">Email <span className="normal-case font-normal text-white/20">(opcional)</span></label>
                <input type="email" value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} placeholder="tu@email.com" className={inputCls} />
              </div>
            </div>
            <div className="flex gap-3 mt-8">
              <button onClick={() => setStep("datetime")} className="flex-1 py-3.5 rounded-xl border border-white/12 text-white/50 hover:text-white hover:border-white/20 transition text-sm font-medium flex items-center justify-center gap-2">
                <ArrowLeft weight="duotone" size={14} /> Atrás
              </button>
              <button
                onClick={() => clientName && clientPhone && setStep("confirm")}
                disabled={!clientName || !clientPhone}
                className="flex-1 py-3.5 rounded-xl bg-[#e84118] text-white font-semibold hover:bg-[#c0392b] transition disabled:opacity-30 text-sm"
              >
                Revisar
              </button>
            </div>
          </div>
        )}

        {/* ── Step: Confirm ── */}
        {step === "confirm" && (
          <div className="bk-step-in">
            <div className="mb-8">
              <p className="text-xs font-bold text-[#e84118] tracking-[0.2em] uppercase mb-2">Último paso</p>
              <h2 className="text-2xl font-black">Confirma tu cita</h2>
            </div>

            {/* Summary card */}
            <div className="bg-[#1a1a1a] border border-white/10 rounded-2xl overflow-hidden mb-4 shadow-xl shadow-black/40">
              {/* Header with gradient */}
              <div className="px-5 py-4 border-b border-white/5 flex items-center gap-3 bg-gradient-to-r from-[#e84118]/10 to-transparent">
                <div className="w-9 h-9 bg-[#e84118]/20 rounded-xl flex items-center justify-center ring-1 ring-[#e84118]/20">
                  <Scissors weight="duotone" size={16} className="text-[#e84118]" />
                </div>
                <div>
                  <p className="font-bold text-white leading-tight">{selectedService?.name}</p>
                  <p className="text-xs text-white/35 mt-0.5">{selectedService?.duration} min · {selectedService && formatPrice(selectedService.price)}</p>
                </div>
              </div>
              {/* Details */}
              <div className="divide-y divide-white/5">
                {selectedBarber && barbers.length > 1 && (
                  <div className="flex justify-between items-center px-5 py-3.5">
                    <span className="text-sm text-white/40">Barbero</span>
                    <span className="text-sm font-semibold text-white">{selectedBarber.name}</span>
                  </div>
                )}
                <div className="flex justify-between items-center px-5 py-3.5">
                  <span className="text-sm text-white/40">Fecha</span>
                  <span className="text-sm font-semibold text-white capitalize">
                    {selectedDate && new Date(selectedDate + "T12:00:00").toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" })}
                  </span>
                </div>
                <div className="flex justify-between items-center px-5 py-3.5">
                  <span className="text-sm text-white/40">Hora</span>
                  <span className="text-sm font-semibold text-white">{selectedTime && formatTime(selectedTime)}</span>
                </div>
                <div className="flex justify-between items-center px-5 py-3.5">
                  <span className="text-sm text-white/40">Duración</span>
                  <span className="text-sm font-semibold text-white">{selectedService?.duration} min</span>
                </div>
                <div className="flex justify-between items-center px-5 py-4 bg-[#e84118]/5">
                  <span className="text-sm font-bold text-white">Total</span>
                  <span className="font-black text-xl text-[#e84118]">{selectedService && formatPrice(selectedService.price)}</span>
                </div>
              </div>
            </div>

            {/* Client summary */}
            <div className="bg-[#1a1a1a] border border-white/12 rounded-xl px-5 py-3.5 mb-8 flex items-center gap-3">
              <div className="w-8 h-8 bg-[#e84118]/15 rounded-full flex items-center justify-center text-[#e84118] font-black text-sm">
                {clientName[0]?.toUpperCase()}
              </div>
              <div>
                <p className="text-sm font-semibold text-white">{clientName}</p>
                <p className="text-xs text-white/35">{clientPhone}</p>
              </div>
            </div>

            <div className="flex gap-3">
              <button onClick={() => setStep("info")} className="flex-1 py-3.5 rounded-xl border border-white/12 text-white/50 hover:text-white hover:border-white/20 transition text-sm font-medium flex items-center justify-center gap-2">
                <ArrowLeft weight="duotone" size={14} /> Atrás
              </button>
              <button
                onClick={handleSubmit}
                disabled={submitting}
                className="flex-1 py-3.5 rounded-xl bg-gradient-to-r from-[#e84118] to-[#c0392b] text-white font-bold shadow-lg shadow-[#e84118]/20 hover:shadow-xl hover:shadow-[#e84118]/35 hover:scale-[1.01] active:scale-[0.98] transition-all duration-200 disabled:opacity-50 text-sm"
              >
                {submitting ? "Agendando..." : "Confirmar Cita"}
              </button>
            </div>

            {error && (
              <div className="mt-4 p-3.5 bg-red-900/20 border border-red-500/20 rounded-xl text-red-400 text-sm">
                {error}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Sticky mini-summary bar ── */}
      {(selectedBarber || selectedService) && step !== "confirm" && (
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-[#000a1a]/96 backdrop-blur-md border-t border-[#F5C842]/10 px-4 py-3">
          <div className="max-w-md mx-auto flex items-center gap-3">
            {/* Avatar */}
            {selectedBarber && (selectedBarber.avatarUrl || selectedBarber.image) ? (
              <img
                src={selectedBarber.avatarUrl || selectedBarber.image || ""}
                alt={selectedBarber.name || ""}
                className="w-8 h-8 rounded-full object-cover flex-shrink-0 ring-1 ring-white/10"
              />
            ) : selectedBarber ? (
              <div className="w-8 h-8 rounded-full bg-[#e84118]/20 flex items-center justify-center flex-shrink-0 text-[#e84118] font-bold text-sm">
                {(selectedBarber.name || "B")[0].toUpperCase()}
              </div>
            ) : (
              <div className="w-8 h-8 rounded-full bg-white/5 flex-shrink-0" />
            )}

            {/* Info */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                {selectedBarber && (
                  <span className="text-[11px] text-white/50 font-medium">{selectedBarber.name}</span>
                )}
                {selectedService && (
                  <>
                    {selectedBarber && <span className="text-white/20 text-[10px]">›</span>}
                    <span className="text-[11px] text-white font-bold truncate">{selectedService.name}</span>
                  </>
                )}
              </div>
              {(selectedDate || selectedTime) && (
                <p className="text-[10px] text-[#F5C842]/70 font-medium mt-0.5">
                  {selectedDate ? new Intl.DateTimeFormat("es-CO", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Bogota" }).format(new Date(selectedDate + "T12:00:00")) : ""}
                  {selectedTime ? ` · ${formatTime(selectedTime)}` : ""}
                </p>
              )}
            </div>

            {/* Price */}
            {selectedService && (
              <p className="text-sm font-bold text-[#e84118] flex-shrink-0">{formatPrice(selectedService.price)}</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
