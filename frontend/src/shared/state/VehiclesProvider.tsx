import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useApi } from '../api/context'
import { StatusError } from '../api/http'
import type { VehicleInput } from '../types'
import { useSession } from './session'
import { VehiclesContext, type VehicleItem } from './vehicles'

/** Deleted between the request for the list and the one for its location. */
const isGone = (error: unknown) => error instanceof StatusError && error.status === 404

export function VehiclesProvider({ children }: { children: ReactNode }) {
  const api = useApi()
  const { status, sessionId, role } = useSession()
  const signedIn = status === 'signed-in'
  const [vehicles, setVehicles] = useState<VehicleItem[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [loadedAt, setLoadedAt] = useState<number | null>(null)
  const [chosenId, setChosenId] = useState<string | null>(null)
  // A response is ignored when a newer load or a mutation started after it.
  const version = useRef(0)
  // A new object for every session, so a late save cannot touch the data of the next one.
  const session = useRef<object | null>(null)

  // Vehicles of an earlier session must not show up again.
  const [loadedFor, setLoadedFor] = useState(sessionId)
  if (loadedFor !== sessionId) {
    setLoadedFor(sessionId)
    setVehicles(null)
    setFailed(false)
    setLoading(true)
    setLoadedAt(null)
  }

  const load = useCallback(async () => {
    const current = ++version.current
    try {
      const list = await api.listVehicles()
      // One failed location must not hide the other vehicles.
      const results = await Promise.allSettled(list.map((vehicle) => api.getLatest(vehicle.id)))
      if (current !== version.current) return false
      const complete = results.every((result) => result.status === 'fulfilled' || isGone(result.reason))
      setVehicles((old) =>
        list.flatMap((vehicle, i): VehicleItem[] => {
          const result = results[i]!
          if (result.status === 'fulfilled') return [{ ...vehicle, latest: result.value }]
          if (isGone(result.reason)) return []
          const known = old?.find((item) => item.id === vehicle.id)
          return [{ ...vehicle, latest: known?.latest ?? null, latestUnknown: !known || known.latestUnknown }]
        }),
      )
      setFailed(!complete)
      setLoading(false)
      if (complete) setLoadedAt(Date.now())
      return complete
    } catch {
      if (current !== version.current) return false
      setFailed(true)
      setLoading(false)
      return false
    }
  }, [api])

  useEffect(() => {
    if (!signedIn) return
    session.current = {}
    // State is only set after the request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
    return () => {
      version.current += 1
      session.current = null
    }
  }, [load, signedIn, sessionId])

  // Another tab may have entered the code of another vehicle, which has the same role.
  const isViewer = signedIn && role === 'viewer'
  useEffect(() => {
    if (!isViewer) return
    const onVisible = () => {
      if (!document.hidden) void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [isViewer, load])

  const refresh = useCallback(() => {
    setLoading(true)
    return load()
  }, [load])

  const refreshQuietly = useCallback(
    () => (loading ? Promise.resolve(false) : load()),
    [loading, load],
  )

  /** Reports whether a change belongs to an earlier session. If so, loads again, because the server has it. */
  const isLate = useCallback(
    (started: object | null) => {
      if (started === session.current) return false
      if (session.current) void load()
      return true
    },
    [load],
  )

  const save = useCallback(
    async (input: VehicleInput, id?: string) => {
      const started = session.current
      const saved = id ? await api.updateVehicle(id, input) : await api.createVehicle(input)
      if (isLate(started)) return
      version.current += 1
      setLoading(false)
      setVehicles((items) =>
        id
          ? (items ?? []).map((item) => (item.id === id ? { ...item, ...saved } : item))
          : [...(items ?? []), { ...saved, latest: null }],
      )
    },
    [api, isLate],
  )

  const remove = useCallback(
    async (id: string) => {
      const started = session.current
      await api.deleteVehicle(id)
      if (isLate(started)) return
      version.current += 1
      setLoading(false)
      setVehicles((items) => (items ?? []).filter((item) => item.id !== id))
    },
    [api, isLate],
  )

  const visible = signedIn ? vehicles : null
  const selected =
    visible?.find((item) => item.id === chosenId) ??
    visible?.find((item) => item.latest) ??
    visible?.[0]
  const selectedId = selected?.id ?? null

  const value = useMemo(
    () => ({
      vehicles: visible,
      loading,
      failed,
      loadedAt,
      selectedId,
      select: setChosenId,
      refresh,
      refreshQuietly,
      save,
      remove,
    }),
    [visible, loading, failed, loadedAt, selectedId, refresh, refreshQuietly, save, remove],
  )
  return <VehiclesContext value={value}>{children}</VehiclesContext>
}
