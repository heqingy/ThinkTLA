---------------------------- MODULE CdcCache ----------------------------
(* A service keeps a cache of one key. Writes reach the database in two  *)
(* phases: the change is appended to the binlog first, and the storage   *)
(* engine makes it visible to readers later. The cache is fed two ways:  *)
(* a CDC stream that reads the binlog, and a poller that reads the table. *)
(* Fix picks the cache's rules:                                          *)
(*   "naive"       CDC applies every event, and the poller copies the table *)
(*   "monotone"    accept a version only if it is newer than the cache's *)
(*   "wait"        CDC pushes an entry only after the table has it       *)
(*   "both"        "wait" and "monotone"                                 *)
(*   "readthrough" a CDC event makes the cache read the table. The read   *)
(*                 and the install are two steps, for CDC and the poller. *)
(*   "readcas"     "readthrough", but the install is one atomic step that *)
(*                 keeps the cache's version unless the new one is newer. *)
EXTENDS Integers, Sequences, TLC

CONSTANT Fix

(* --algorithm CdcCache
variables
  binlog = <<>>,   \* versions appended to the binlog, in order
  tbl = 0,         \* the version readers see in the table
  cache = 0,       \* the version the cache holds
  pushed = 0;      \* how many binlog entries CDC has pushed

define
  Monotone == Fix \in {"monotone", "both"}
  WaitVisible == Fix \in {"wait", "both"}
  ReadThrough == Fix \in {"readthrough", "readcas"}
  CAS == Fix = "readcas"
  \* The version the cache holds after CDC pushes binlog entry v (not read-through).
  OnPush(v) == IF Monotone /\ cache >= v THEN cache ELSE v
  \* The version the cache holds after it installs v, read from the table (read-through).
  InstallRT(v) == IF CAS /\ v <= cache THEN cache ELSE v
  \* The poller copies the table when it is behind (naive: whenever they differ).
  Stale == IF Fix = "naive" THEN cache /= tbl ELSE cache < tbl

  \* (a) every write eventually becomes visible in the table
  Visible == <>(tbl = 2)
  \* (b) the cache never holds a newer version than the table
  CacheNotAhead == cache <= tbl
  \* (c) the cache never goes back to an older version
  CacheNeverGoesBack == [][cache' >= cache]_cache
  \* (d) the cache eventually holds the last version (so a cache that never updates can't pass (b) and (c) vacuously)
  Fresh == <>(cache = 2)
end define;

fair process Writer = "Writer"
begin
  Append1: binlog := Append(binlog, Len(binlog) + 1);
  Append2: binlog := Append(binlog, Len(binlog) + 1);
end process;

fair process Engine = "Engine"
begin
  Commit1: await tbl < Len(binlog);
           tbl := tbl + 1;
  Commit2: await tbl < Len(binlog);
           tbl := tbl + 1;
end process;

fair process CDC = "CDC"
variable rd = 0;   \* the version CDC read from the table (read-through)
begin
  Push1: await 1 <= Len(binlog) /\ (IF WaitVisible THEN 1 <= tbl ELSE TRUE);
         if ReadThrough then
           ReadTable1: rd := tbl;
           Install1: cache := InstallRT(rd);
                     pushed := 1;
         else
           cache := OnPush(1);
           pushed := 1;
         end if;
  Push2: await 2 <= Len(binlog) /\ (IF WaitVisible THEN 2 <= tbl ELSE TRUE);
         if ReadThrough then
           ReadTable2: rd := tbl;
           Install2: cache := InstallRT(rd);
                     pushed := 2;
         else
           cache := OnPush(2);
           pushed := 2;
         end if;
end process;

fair process Poller = "Poller"
variable pr = 0;   \* the version the poller read from the table (read-through)
begin
  Poll:
    while cache /= 2 \/ pushed < 2 do
      await Stale;
      if ReadThrough then
        PollRead: pr := tbl;
        PollInstall: cache := InstallRT(pr);
      else
        cache := tbl;
      end if;
    end while;
end process;

end algorithm; *)
=============================================================================
