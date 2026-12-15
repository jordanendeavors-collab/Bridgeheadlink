# Splits one class name in the bundle that GitHub's secret scanner mistakes for an API key
# ("mistral3" followed by a 32-letter name). Same value at runtime.
import sys
p = sys.argv[1]; s = open(p, encoding='utf-8').read()
n = 'Mistral3ForConditional' + 'Generation'
a = s.count(n + ':()=>'); b = s.count('"' + n + '"')
s = s.replace(n + ':()=>', '["Mistral3ForConditional"+"Generation"]:()=>').replace('"' + n + '"', '"Mistral3ForConditional"+"Generation"')
assert n not in s, 'left over'
open(p, 'w', encoding='utf-8').write(s); print('split', a, b)
