import test from 'node:test';
import assert from 'node:assert/strict';
import { formulaToLatex, splitInlineMath } from './mathFormat';

test('formulaToLatex converts plain ASCII Bernoulli equation with Bengali constant to KaTeX LaTeX', () => {
  assert.equal(
    formulaToLatex('P + (1/2)*rho*v^2 = ধ্রুবক'),
    'P + \\frac{1}{2} \\cdot \\rho \\cdot v^{2} = \\text{ধ্রুবক}'
  );
});

test('formulaToLatex converts momentum conservation and Unicode symbols cleanly', () => {
  assert.equal(
    formulaToLatex("m1*v1 + m2*v2 = m1*v1' + m2*v2'"),
    "m_{1} \\cdot v_{1} + m_{2} \\cdot v_{2} = m_{1} \\cdot v_{1}' + m_{2} \\cdot v_{2}'"
  );
  assert.equal(
    formulaToLatex('Σp_initial = Σp_final'),
    '\\Sigma p_{\\text{initial}} = \\Sigma p_{\\text{final}}'
  );
});

test('formulaToLatex preserves existing LaTeX commands and wraps Bengali text', () => {
  assert.equal(
    formulaToLatex('$$F = G\\frac{m_1 m_2}{r^2}$$'),
    'F = G\\frac{m_1 m_2}{r^2}'
  );
  assert.equal(
    formulaToLatex('E = \\text{গতিশক্তি} + \\text{বিভবশক্তি}'),
    'E = \\text{গতিশক্তি} + \\text{বিভবশক্তি}'
  );
});

test('splitInlineMath splits mixed Bengali prose and $...$/$$...$$ math segments', () => {
  const segs = splitInlineMath('বেগ $v = u + at$ হলে $$s = ut + \\frac{1}{2}at^2$$ হবে।');
  assert.deepEqual(segs, [
    { type: 'text', value: 'বেগ ', display: false },
    { type: 'math', value: 'v = u + at', display: false },
    { type: 'text', value: ' হলে ', display: false },
    { type: 'math', value: 's = ut + \\frac{1}{2}at^2', display: true },
    { type: 'text', value: ' হবে।', display: false },
  ]);
});

test('formulaToLatex repairs JSON-unescaped control characters like \\t in \\text and \\f in \\frac', () => {
  assert.equal(
    formulaToLatex('v_{\text{avg}} = \frac{\text{s}}{\text{t}}'),
    'v_{\\text{avg}} = \\frac{\\text{s}}{\\text{t}}'
  );
  assert.equal(
    formulaToLatex('P + \frac{1}{2}\rho v^2'),
    'P + \\frac{1}{2}\\rho v^2'
  );
});

