import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findRefs } from '../src/extract.ts'
import { findDates } from '../src/dates.ts'
import { canonical, typed, sameNumber } from '../src/number.ts'

test('one number, however it is written, has one spelling', () => {
  const same = [
    ['SEBI/HO/MIRSD/POD-1/P/CIR/2024/047', 'MIRSD/PoD1/2024/47', 'SEBI/HO/MIRSD/MIRSD-PoD1/P/CIR/2024/47'],
    ['CIR/MRD/DP/22/2010', 'MRD/DP/22/2010'], ['CIR/ISD/01/2015', 'Cir/ISD/1/2015'],
    ['SEBI/IMD/CIR No. 8/132968/08', 'IMD/CIR8/132968/2008'],
    ['SEBI/HO/DDHS/P/CIR/2025/00000 00073', 'SEBI/HO/DDHS/P/CIR/2025/73'],
  ]
  for (const n of same.flat().concat('DOR.No.5/01.01.001/2020-21', 'No.1424/10.27.00/2016-16')) assert.equal(canonical(canonical(n)), canonical(n), n)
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
  assert.equal(findDates('dated August 09,2024')[0]?.iso, '2024-08-09')
})

test('different serials, departments or years stay different', () => {
  const apart = [
    ['CFD/DIL1/CIR/2/2020', 'CFD/DIL1/CIR/12/2020', 'CFD/DIL1/CIR/22/2020', 'CFD/DIL1/CIR/32/2020'],
    ['CIR/MRD/P/2017/20', 'CIR/MRD/P/2017', 'CIR/MRD/P/2018/20'],
    ['MRD/DP/2/2010', 'MRD/DP/22/2010', 'MRD/DP/22/2011', 'MIRSD/DP/22/2010'],
  ]
  for (const numbers of apart) assert.equal(new Set(numbers.map(canonical)).size, numbers.length, numbers.join(' | '))
})

test('a Roman PoD number and a number written serial first are read', () => {
  assert.equal(canonical('SEBI/HO/AFD/PoD-I/P/CIR/2023/098'), canonical('AFD/PoD1/2023/98'))
  assert.equal(canonical('CFD/DIL1/CIR/238/2020'), canonical('SEBI/HO/CFD/DIL1/CIR/P/2020/238'))
})

test('a number typed with dashes is read, and a long awkward one costs nothing', () => {
  assert.equal(typed('CIR-MRD-DP-22-2010'), canonical('CIR/MRD/DP/22/2010'))
  const started = performance.now()
  typed('!-'.repeat(100_000))
  assert.ok(performance.now() - started < 1000)
})

test('Roman after a hyphen, a "Cir No -" label and a serial stuck to its department are one spelling', () => {
  assert.equal(canonical('SEBI/HO/IMD/IMD-I DOF2/P/CIR/2021/550'), canonical('IMD/IMD-1 DOF2/2021/550'))
  assert.equal(canonical('Cir No - MFD/CIR.No 23/066/2003'), canonical('MFD/CIR No. 23/066/2003'))
  assert.equal(canonical('SEBI/HO/IMD/IMD-I/DOF1/P/CIR/2021/693'), canonical('SEBI/HO/IMD/IMD-I DOF1/P/CIR/2021/693'))
  assert.equal(canonical('CIR/MRD/DP31/2014'), canonical('CIR/MRD/DP/31/2014'))
  assert.notEqual(canonical('SEBI/HO/IMD/DF2/OW/P/2016/1'), canonical('SEBI/HO/IMD/DF2/P/2016/1'))
})

test('two spellings inside one document are one number only when serial, file number and year agree', () => {
  const same = (a: string, b: string) => sameNumber(canonical(a), canonical(b))
  assert.ok(same('DBR.BP.BC.No.25/08.12.014/2014-15', 'DBOD.BP.BC.No.25/08.12.014/2014-15'))
  assert.ok(same('DNBR.PD.008/03.10.119/2016-17', 'PD.008/03.10.119/2016-17'))
  assert.ok(same('UBD.No.3/12.05.001/2014-15', 'UBD.No.3/12.05.001/2014'))
  assert.ok(!same('DBOD.BC.No.37/04.02.01/2006-07', 'DBOD.BC.No.36/04.02.01/2006-07'))
  assert.ok(!same('DBOD.BC.No.37/04.02.01/2006-07', 'DBOD.BC.No.37/04.02.01/2007-08'))
  assert.ok(!same('DBOD.BC.No.37/04.02.01/2006-07', 'DBOD.BC.No.37/04.02.02/2006-07'))
})
