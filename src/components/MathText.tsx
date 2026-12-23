import React, { useMemo } from 'react';
import katex from 'katex';
import { formulaToLatex, splitInlineMath } from '../utils/mathFormat';

interface FormulaMathProps {
  expression: string;
  displayMode?: boolean;
  className?: string;
}

export const FormulaMath: React.FC<FormulaMathProps> = ({
  expression,
  displayMode = false,
  className = '',
}) => {
  const html = useMemo(() => {
    const tex = formulaToLatex(expression);
    if (!tex) return '';
    try {
      return katex.renderToString(tex, {
        displayMode,
        throwOnError: false,
        strict: 'ignore',
        trust: false,
      });
    } catch {
      return '';
    }
  }, [expression, displayMode]);

  if (!html) {
    return <span className={className}>{expression}</span>;
  }

  return (
    <span
      className={`restart-katex ${displayMode ? 'block overflow-x-auto' : 'inline-block align-middle'} ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

interface MathInlineProps {
  text: string;
  className?: string;
}

export const MathInline: React.FC<MathInlineProps> = ({ text, className = '' }) => {
  const segments = useMemo(() => splitInlineMath(text), [text]);

  if (segments.length === 1 && segments[0].type === 'text') {
    return <span className={className}>{text}</span>;
  }

  return (
    <span className={className}>
      {segments.map((seg, i) =>
        seg.type === 'math' ? (
          <FormulaMath key={i} expression={seg.value} displayMode={seg.display} />
        ) : (
          <React.Fragment key={i}>{seg.value}</React.Fragment>
        )
      )}
    </span>
  );
};
