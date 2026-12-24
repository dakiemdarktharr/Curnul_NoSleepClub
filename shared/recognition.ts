import type { WorkRole } from './work.js'

export type RecognitionRow = {
  role: WorkRole
  eligible: number
  confirmed: number
  withdrawn: number
  undecided: number
}
