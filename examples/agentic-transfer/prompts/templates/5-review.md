# Template: independent review

Review variants/<variant>/ against spec/WireTransferFixed.tla and architecture.md. You didn't
write it. For each finding, give:

- the spec action or invariant it breaks;
- the code location (file:line);
- a reproducer: a schedule, a request sequence, or a check.py run that shows it.

Findings without a reproducer are questions; label them so. Don't fix anything. Where you and
the author disagree, say so plainly; the owner decides, and the decision goes into context.md.
