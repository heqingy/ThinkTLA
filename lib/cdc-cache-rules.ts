// The lines of public/specs/CdcCache.tla that depend on the Fix constant, written
// out for one rule set. The file keeps every rule set in one place, as IF
// expressions on Fix; this is what each one reads as, so the page can show a
// fix as a diff against the naive rules. It mirrors cdcSpec in cdc-cache.ts.
import { FIX_NAME, FIXES, type Fix } from './cdc-cache.ts'

export function cdcRules(fix: Fix): string {
  const monotone = fix === 'monotone' || fix === 'both'
  const wait = fix === 'wait' || fix === 'both'
  const readThrough = fix === 'readthrough' || fix === 'readcas'
  const cas = fix === 'readcas'
  const L: string[] = ['define']
  if (readThrough) L.push(cas ? '  InstallRT(v) == IF v <= cache THEN cache ELSE v' : '  InstallRT(v) == v')
  else L.push(monotone ? '  OnPush(v) == IF cache >= v THEN cache ELSE v' : '  OnPush(v) == v')
  L.push(fix === 'naive' ? '  Stale == cache /= tbl' : '  Stale == cache < tbl')
  L.push('end define;', '', 'fair process CDC = "CDC"')
  if (readThrough) L.push(String.raw`variable rd = 0;   \* the version CDC read from the table (read-through)`)
  L.push('begin')
  for (const n of [1, 2]) {
    L.push(`  Push${n}: await ${n} <= Len(binlog)${wait ? String.raw` /\ ${n} <= tbl` : ''};`)
    if (readThrough) L.push(`         ReadTable${n}: rd := tbl;`, `         Install${n}: cache := InstallRT(rd);`, `                   pushed := ${n};`)
    else L.push(`         cache := OnPush(${n});`, `         pushed := ${n};`)
  }
  L.push('end process;', '', 'fair process Poller = "Poller"')
  if (readThrough) L.push(String.raw`variable pr = 0;   \* the version the poller read from the table (read-through)`)
  L.push('begin', '  Poll:', String.raw`    while cache /= 2 \/ pushed < 2 do`, '      await Stale;')
  if (readThrough) L.push('      PollRead: pr := tbl;', '      PollInstall: cache := InstallRT(pr);')
  else L.push('      cache := tbl;')
  L.push('    end while;', 'end process;')
  return L.join('\n')
}

/** Every rule set but the naive one, for a picker. */
export const CDC_RULE_VARIANTS = FIXES.filter((f) => f !== 'naive').map((f) => ({ value: f, label: FIX_NAME[f], after: cdcRules(f) }))

export const CDC_RULES_NAIVE = cdcRules('naive')
