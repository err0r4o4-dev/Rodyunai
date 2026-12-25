import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useToast } from '../ui/toast'
import { useSession } from './session'

export function useSignOut() {
  const { signOut } = useSession()
  const toast = useToast()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const leave = async () => {
    setBusy(true)
    try {
      await signOut()
      await navigate('/') // shows the login page
    } catch {
      toast('ออกจากระบบไม่สำเร็จ ลองอีกครั้ง', 'error')
    } finally {
      setBusy(false)
    }
  }
  return { busy, leave }
}
