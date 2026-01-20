# @agentwatch/review Specification

Non-obvious algorithmic details. For API usage, see README.md. For type definitions, see `src/types.ts`.

## Entropy Detection

Identifies high-entropy strings that may be undiscovered secrets.

**Algorithm**: Shannon entropy
```
H(X) = -Σ p(x) * log₂(p(x))
```
where `p(x)` is the frequency of character `x` in the string.

**Parameters**:
| Parameter | Value | Rationale |
|-----------|-------|-----------|
| Default threshold | 4.0 bits | English text ~1.0-1.5, base64 secrets ~5.5-6.0 |
| Minimum length | 20 chars | Shorter strings have unreliable entropy |
| Character set | `[A-Za-z0-9_\-+=\/]` | Common in secrets/tokens |

**Exclusions**:
- Strings already containing redaction markers (`<...>`)
- Pure hex strings (likely hashes, not secrets)

## Risk Scoring

Evaluates transcript shareability based on detected sensitive content.

**Risk Levels**:
| Level | Condition | Share Candidate |
|-------|-----------|-----------------|
| low | secrets=0 AND pii < threshold AND paths < threshold | Yes |
| medium | pii ≥ threshold OR paths ≥ threshold (no secrets) | No |
| high | secrets ≥ threshold | No |

**Default Thresholds** (configurable):
| Category | Threshold | Notes |
|----------|-----------|-------|
| secrets | 1 | Any secret triggers high risk |
| pii | 1 | Any PII triggers medium+ |
| paths | 1 | Any path triggers medium+ |

**Token Estimation**: `approxTokens = textLength / 4`

## Redaction Profiles

| Profile | secrets | pii | paths | entropy | threshold |
|---------|---------|-----|-------|---------|-----------|
| minimal | ✓ | | | | |
| standard | ✓ | ✓ | | | |
| strict | ✓ | ✓ | ✓ | | |
| paranoid | ✓ | ✓ | ✓ | ✓ | 4.0 |

## Redaction Rules

Rules are defined in `src/redaction.ts:REDACTION_RULES`. Each rule has:
- `id`: unique identifier for reporting
- `category`: `secrets` | `pii` | `paths`
- `regex`: pattern to match
- `replacement`: redaction placeholder (e.g., `<OPENAI_KEY>`)

**Categories**:
- **secrets**: API keys, tokens, database URLs, private keys, JWTs
- **pii**: emails, phone numbers, SSN, credit cards, IP addresses
- **paths**: Unix `/Users/*`, `/home/*`; Windows `C:\Users\*`

**Order of Operations**:
1. Code block masking (if enabled)
2. Custom regex patterns
3. Built-in redaction rules
4. Entropy detection (on remaining text)

## Residue Detection

Post-redaction scan warns about patterns that may indicate incomplete redaction. Uses simplified versions of the main rules to catch edge cases. Warnings are advisory, not blocking.
