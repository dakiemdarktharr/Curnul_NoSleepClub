// The adapter only accepts small positive integers. Check the decimal point
// against the last significant digit before trusting a rounded JS number.
function isIntegerToken(token: string) {
  const [mantissa, exponent = '0'] = token.split(/[eE]/)
  const [whole, fraction = ''] = mantissa.split('.')
  const digits = whole + fraction
  let end = digits.length
  while (end && digits[end - 1] === '0') end--
  return end <= whole.length + Number(exponent)
}

type Frame = {
  names?: Set<string>
  index: number
  onPath: boolean
}

// JSON.parse validates syntax but loses repeated names and numeric spelling.
// Walk only validated, size-limited input, using one frame per open container.
export function parseVnptJson(raw: string, answerPath?: string[]): unknown {
  const parsed: unknown = JSON.parse(raw)
  const stack: Frame[] = []
  const tokens = /"(?:[^"\\]|\\.)*"|[{}\[\]]|true|false|null|[-+0-9.eE]+/g
  let name: string | undefined
  for (const [token] of raw.matchAll(tokens)) {
    if (token === '}' || token === ']') {
      stack.pop()
      continue
    }
    const parent = stack.at(-1)
    if (parent?.names && name === undefined) {
      const key: string = JSON.parse(token)
      if (parent.names.has(key)) throw new SyntaxError('Duplicate JSON key')
      parent.names.add(key)
      name = key
      continue
    }

    const key = name ?? (parent ? String(parent.index++) : '')
    name = undefined
    if (token === '{' || token === '[') {
      const onPath = parent
        ? parent.onPath && answerPath?.[stack.length - 1] === key
        : answerPath !== undefined
      stack.push({ names: token === '{' ? new Set() : undefined, index: 0, onPath })
    } else if (parent?.onPath && stack.length - 1 === answerPath?.length &&
               (key === 'amount' || key === 'clause') && /^[-0-9]/.test(token) &&
               !isIntegerToken(token)) {
      throw new SyntaxError('Non-integer answer')
    }
  }
  return parsed
}
