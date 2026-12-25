import type { Location, VehicleType } from '../types'

export const VEHICLE_TYPES: { value: VehicleType; label: string }[] = [
  { value: 'motorcycle', label: 'มอเตอร์ไซค์' },
  { value: 'car', label: 'รถยนต์' },
  { value: 'bicycle', label: 'จักรยาน' },
  { value: 'other', label: 'อื่นๆ' },
]

export const typeLabel = (type: VehicleType) =>
  VEHICLE_TYPES.find(({ value }) => value === type)?.label ?? 'อื่นๆ'

export const VEHICLE_COLORS = [
  { value: '#2ACFB4', label: 'เขียวมินต์' },
  { value: '#F96D8B', label: 'ชมพู' },
  { value: '#F6DC57', label: 'เหลือง' },
  { value: '#6FA8FF', label: 'ฟ้า' },
  { value: '#C08CFF', label: 'ม่วง' },
  { value: '#FF9F5A', label: 'ส้ม' },
] as const

export const accuracyText = (location: Location) =>
  `แม่นยำประมาณ ${Math.round(location.accuracyM).toLocaleString('th-TH')} ม.`

export const sourceText = (location: Location) =>
  location.source === 'apple' ? 'จาก Apple Find My' : 'จาก Google Find Hub'
