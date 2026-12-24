import {expect,it} from 'vitest'
import {record,timedRequest} from '../server/requestTiming'
it('keeps cumulative stage durations isolated across overlapping requests',async()=>{
 const [first,second]=await Promise.all([1,2].map(n=>timedRequest(async()=>{
  record('read',10*n)
  await Promise.resolve()
  record('read',2)
  return n
 })))
 expect(first.timing).toMatch(/^read;dur=12, total;dur=[0-9]+$/)
 expect(second.timing).toMatch(/^read;dur=22, total;dur=[0-9]+$/)
})
