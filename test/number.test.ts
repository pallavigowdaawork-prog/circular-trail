import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findRefs } from '../src/extract.ts'
import { findDates } from '../src/dates.ts'
import { canonical } from '../src/number.ts'

test('one number, however it is written, has one spelling', () => {
  const same = [
    ['SEBI/HO/MIRSD/POD-1/P/CIR/2024/047', 'MIRSD/PoD1/2024/47', 'SEBI/HO/MIRSD/MIRSD-PoD1/P/CIR/2024/47'],
    ['CIR/MRD/DP/22/2010', 'MRD/DP/22/2010'], ['CIR/ISD/01/2015', 'Cir/ISD/1/2015'],
    ['SEBI/IMD/CIR No. 8/132968/08', 'IMD/CIR8/132968/2008'],
    ['SEBI/HO/DDHS/P/CIR/2025/00000 00073', 'SEBI/HO/DDHS/P/CIR/2025/73'],
  ]
  for (const n of same.flat().concat('DOR.No.5/01.01.001/2020-21')) assert.equal(canonical(canonical(n)), canonical(n), n)
  for (const spellings of same) assert.equal(new Set(spellings.map(canonical)).size, 1, spellings.join(' | '))
})

test('a number is found whole, with broken words and every ending', () => {
  const found = (text: string) => findRefs(text).map(canonical)
  assert.deepEqual(found('SE BI/H O/AFD/PoD/P/CIR/2 023/053 dated April 10, 2023'), [canonical('AFD/PoD/2023/53')])
  assert.deepEqual(found('see SEBI/HO/DDHS/PoD1/P/CIR/2025/7 2 Simplification'), [canonical('DDHS/PoD1/2025/72')])
  assert.deepEqual(found('SEBI/HO/CFD/OW/P/2021/12814/1'), [canonical('CFD/OW/2021/12814/1')])
  assert.deepEqual(found('Circular MRD/DP/22/2010dated July 29'), [canonical('MRD/DP/22/2010')])
  assert.equal(found('2024/22SEBI/H O/AFD-1/PoD/P/CIR/2023/053').length, 1)
  assert.deepEqual(found('SEBI/HO/CFD/CIR/P/2024/5 12 May'), [canonical('CFD/2024/5')])
})

test('a date with no space after the month is read', () => {
  assert.equal(findDates('dated November18, 2024')[0]?.iso, '2024-11-18')
})
