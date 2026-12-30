# TechCode E4 native Git: original bounded parser and contract checker

Partial source-only archive. It contains two original research source files: git_adapter.py (a bounded parser of selected NUL-delimited ordinary Git status and diff messages with caller-supplied key declarations and exit status) and spc.py (a common audit/preservation/aggregation checker requiring caller-supplied facts, eligibility and required/aligned inputs). The parser is limited to ordinary ASCII paths, regular-file modes, SHA-1-length object IDs, and selected status/diff kinds; it is not a general-purpose Git implementation.

The source files were byte-preserved from the independently retained historical synthetic native-Git study archive. This release contains no historical fixture data, command driver, raw observed Git outputs, caller-supplied expected truth, oracle, private evaluator, control materials or actual user documents. It is not a runnable complete reproduction of the native study, independent data verification or claim of general performance or deployed system behavior.

The original research source is MIT licensed (LICENSE-code). File integrity is listed in MANIFEST.json.
