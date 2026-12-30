// Um tamanho de letra so para valores que ficam lado a lado (#156). Com o
// adjustsFontSizeToFit cada caixa encolhia por conta propria, e um valor menor
// podia aparecer com letra maior que o vizinho. Aqui o tamanho sai do valor
// mais largo e vale para todos; o adjustsFontSizeToFit fica so de reserva.

// Largura aproximada de cada caractere, em "em", na fonte do sistema em
// negrito. Arredondada para cima: errar para mais so deixa a letra um pouco
// menor, errar para menos faria a caixa encolher sozinha de novo.
const CHAR_EM = {
  ' ': 0.3,
  ' ': 0.3,
  '.': 0.32,
  ',': 0.32,
  R: 0.72,
  $: 0.64,
};
const DEFAULT_CHAR_EM = 0.66;

export const estimateTextEm = (text) => Array.from(String(text ?? ''))
  .reduce((sum, char) => sum + (CHAR_EM[char] ?? DEFAULT_CHAR_EM), 0);

// `availableWidth` e o espaco de texto de uma caixa, em pontos. `fontScale` e o
// aumento de letra do aparelho que o Text vai aplicar (ja limitado pelo
// maxFontSizeMultiplier). Devolve o `fontSize` para passar ao Text, em passos
// de meio ponto, entre `minSize` e `baseSize`.
export const getSharedFontSize = (texts, availableWidth, { baseSize, minSize, fontScale = 1 }) => {
  const widestEm = Math.max(0, ...(Array.isArray(texts) ? texts : []).map(estimateTextEm));

  if (!(availableWidth > 0) || widestEm === 0) {
    return baseSize;
  }

  const fitted = availableWidth / (widestEm * Math.max(Number(fontScale) || 1, 0.1));
  return Math.max(minSize, Math.min(baseSize, Math.floor(fitted * 2) / 2));
};
