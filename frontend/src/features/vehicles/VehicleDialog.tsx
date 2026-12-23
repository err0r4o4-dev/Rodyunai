import { useState } from 'react'
import { VEHICLE_COLORS, VEHICLE_TYPES } from '../../shared/lib/vehicle'
import { useVehicles, type VehicleItem } from '../../shared/state/vehicles'
import type { VehicleInput } from '../../shared/types'
import { Button } from '../../shared/ui/Button'
import { Dialog } from '../../shared/ui/Dialog'
import { useToast } from '../../shared/ui/toast'
import { ColorDot, VehicleIcon } from '../../shared/ui/VehicleIcon'

type Props = { open: boolean; item: VehicleItem | null; session: number; onClose: () => void }

export function VehicleDialog({ open, item, session, onClose }: Props) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onClose={onClose} locked={busy} title={item ? 'แก้ไขรถ' : 'เพิ่มรถ'}>
      <VehicleForm key={session} item={item} busy={busy} setBusy={setBusy} onClose={onClose} />
    </Dialog>
  )
}

type FormProps = {
  item: VehicleItem | null
  busy: boolean
  setBusy: (busy: boolean) => void
  onClose: () => void
}

function VehicleForm({ item, busy, setBusy, onClose }: FormProps) {
  const { save } = useVehicles()
  const toast = useToast()
  const [values, setValues] = useState<VehicleInput>({
    name: item?.name ?? '',
    type: item?.type ?? 'motorcycle',
    color: item?.color ?? VEHICLE_COLORS[0].value,
  })
  const [nameMissing, setNameMissing] = useState(false)
  const [failed, setFailed] = useState(false)

  const submit = async () => {
    const name = values.name.trim()
    if (!name) {
      setNameMissing(true)
      document.getElementById('vehicle-name')?.focus()
      return
    }
    setBusy(true)
    setFailed(false)
    try {
      await save({ ...values, name }, item?.id)
      onClose()
      toast('บันทึกแล้ว')
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void submit()
      }}
    >
      <div>
        <label htmlFor="vehicle-name" className="mb-1 block font-semibold">
          ชื่อรถ
        </label>
        <input
          id="vehicle-name"
          className="field"
          required
          maxLength={60}
          autoComplete="off"
          value={values.name}
          aria-invalid={nameMissing}
          aria-describedby={nameMissing ? 'vehicle-name-error' : undefined}
          onChange={(event) => {
            setValues({ ...values, name: event.target.value })
            setNameMissing(false)
          }}
        />
        {nameMissing && (
          <p id="vehicle-name-error" role="alert" className="mt-1 text-sm text-danger">
            กรุณาใส่ชื่อรถ
          </p>
        )}
      </div>

      <fieldset>
        <legend className="mb-1 font-semibold">ประเภท</legend>
        <div className="grid gap-2 min-[360px]:grid-cols-2">
          {VEHICLE_TYPES.map(({ value, label }) => (
            <label key={value} className="choice">
              <input
                type="radio"
                name="type"
                className="sr-only"
                checked={values.type === value}
                onChange={() => setValues({ ...values, type: value })}
              />
              <VehicleIcon type={value} className="size-5 shrink-0" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1 font-semibold">สี</legend>
        <div className="grid grid-cols-2 gap-2 min-[400px]:grid-cols-3">
          {VEHICLE_COLORS.map(({ value, label }) => (
            <label key={value} className="choice">
              <input
                type="radio"
                name="color"
                className="sr-only"
                checked={values.color === value}
                onChange={() => setValues({ ...values, color: value })}
              />
              <ColorDot color={value} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      {failed && (
        <p role="alert" className="appear text-danger">
          บันทึกไม่สำเร็จ ลองอีกครั้ง
        </p>
      )}
      <div className="flex justify-end gap-3">
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          ยกเลิก
        </Button>
        <Button type="submit" busy={busy}>
          บันทึก
        </Button>
      </div>
    </form>
  )
}
