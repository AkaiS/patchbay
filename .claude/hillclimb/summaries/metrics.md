# Purpose eval metrics

- **Faithful** (headline): the judge splits the purpose into atomic claims and checks each against the exact summarizer input (source code plus extracted facts). 1 when every claim is supported; 0 when any claim is unsupported or contradicted, or the purpose is empty.
- **Complete**: 1 when the purpose states the item's main behavior for a caller and the judge lists no caller-relevant fact it leaves out (an unexpected side effect, a return value callers depend on).
- **Format**: programmatic. At most 40 words and 2 sentences, no heading, label, quotes or second paragraph.
- **Bad claims**: count of unsupported plus contradicted claims.

Judge: `claude-fable-5-2` (not one of the three models under test). Summarizer calls run with `fallbacks` off so each variant is one model.
