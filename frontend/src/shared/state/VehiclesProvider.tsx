import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useApi } from '../api/context'
import { NoServerError } from '../api/http'
import type { VehicleInput } from '../types'
import { VehiclesContext, type VehicleItem } from './vehicles'

export function VehiclesProvider({ children }: { children: ReactNode }) {
  const api = useApi()
  const [vehicles, setVehicles] = useState<VehicleItem[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [needsServer, setNeedsServer] = useState(false)
  const [chosenId, setChosenId] = useState<string | null>(null)
  // A response is ignored when a newer load or a mutation started after it.
  const version = useRef(0)

  const load = useCallback(async () => {
    const current = ++version.current
    try {
      const list = await api.listVehicles()
      const items = await Promise.all(
        list.map(async (vehicle) => ({ ...vehicle, latest: await api.getLatest(vehicle.id) })),
      )
      if (current !== version.current) return false
      setVehicles(items)
      setFailed(false)
      setNeedsServer(false)
      setLoading(false)
      return true
    } catch (error) {
      if (current !== version.current) return false
      setFailed(true)
      setNeedsServer(error instanceof NoServerError)
      setLoading(false)
      return false
    }
  }, [api])

  useEffect(() => {
    // State is only set after the request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const refresh = useCallback(() => {
    setLoading(true)
    return load()
  }, [load])

  const reset = useCallback(() => {
    setVehicles(null)
    setFailed(false)
    setNeedsServer(false)
    void refresh()
  }, [refresh])

  const save = useCallback(
    async (input: VehicleInput, id?: string) => {
      const saved = id ? await api.updateVehicle(id, input) : await api.createVehicle(input)
      version.current += 1
      setLoading(false)
      setVehicles((items) =>
        id
          ? (items ?? []).map((item) => (item.id === id ? { ...item, ...saved } : item))
          : [...(items ?? []), { ...saved, latest: null }],
      )
    },
    [api],
  )

  const remove = useCallback(
    async (id: string) => {
      await api.deleteVehicle(id)
      version.current += 1
      setLoading(false)
      setVehicles((items) => (items ?? []).filter((item) => item.id !== id))
    },
    [api],
  )

  const selected =
    vehicles?.find((item) => item.id === chosenId) ??
    vehicles?.find((item) => item.latest) ??
    vehicles?.[0]
  const selectedId = selected?.id ?? null

  const value = useMemo(
    () => ({
      vehicles,
      loading,
      failed,
      needsServer,
      selectedId,
      select: setChosenId,
      refresh,
      reset,
      save,
      remove,
    }),
    [vehicles, loading, failed, needsServer, selectedId, refresh, reset, save, remove],
  )
  return <VehiclesContext value={value}>{children}</VehiclesContext>
}
