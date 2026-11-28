import {
  MAX_DURATION_MINUTES,
  MIN_DURATION_MINUTES,
  calculateEndAt,
  clampDuration,
  durationToRulerOffset,
  formatRulerLabel,
  getEffectiveDuration,
  getInitialCustomDuration,
  getRulerTicks,
  normalizeCustomDuration,
  parseTypedDuration,
  rulerOffsetToDuration,
} from '../appointmentDuration';

const TICK = 12;

describe('getEffectiveDuration', () => {
  it('usa a soma dos servicos quando nao ha ajuste', () => {
    expect(getEffectiveDuration(40, null)).toBe(40);
  });

  it('usa o ajuste quando existe', () => {
    expect(getEffectiveDuration(40, 30)).toBe(30);
  });
});

describe('normalizeCustomDuration', () => {
  it('guarda o ajuste quando difere do padrao', () => {
    expect(normalizeCustomDuration({ defaultMinutes: 40, minutes: 30 })).toBe(30);
  });

  it('deixa de ser ajuste ao chegar exatamente no padrao', () => {
    expect(normalizeCustomDuration({ defaultMinutes: 40, minutes: 40 })).toBeNull();
  });

  it('respeita o minimo e o teto que a API aceita', () => {
    expect(normalizeCustomDuration({ defaultMinutes: 40, minutes: 1 })).toBe(MIN_DURATION_MINUTES);
    expect(normalizeCustomDuration({ defaultMinutes: 40, minutes: 900 })).toBe(MAX_DURATION_MINUTES);
  });
});

describe('clampDuration', () => {
  it('arredonda para minuto inteiro', () => {
    expect(clampDuration(32.4)).toBe(32);
  });
});

describe('parseTypedDuration', () => {
  it('aceita qualquer minuto inteiro dentro do limite, nao so de 5 em 5', () => {
    expect(parseTypedDuration('32')).toEqual({ minutes: 32 });
  });

  it('ignora o que nao e digito', () => {
    expect(parseTypedDuration(' 45 min')).toEqual({ minutes: 45 });
  });

  it('recusa vazio, abaixo do minimo e acima de 12 h', () => {
    expect(parseTypedDuration('')).toHaveProperty('error');
    expect(parseTypedDuration('3')).toHaveProperty('error');
    expect(parseTypedDuration('721')).toHaveProperty('error');
  });
});

describe('formatRulerLabel', () => {
  it('mostra minutos ate 1 h e horas depois', () => {
    expect(formatRulerLabel(30)).toBe('30');
    expect(formatRulerLabel(60)).toBe('1h');
    expect(formatRulerLabel(90)).toBe('1h30');
    expect(formatRulerLabel(125)).toBe('2h05');
  });
});

describe('barrinha de duracao', () => {
  it('cobre do minimo ao teto de 5 em 5', () => {
    const ticks = getRulerTicks();
    expect(ticks[0]).toBe(MIN_DURATION_MINUTES);
    expect(ticks[ticks.length - 1]).toBe(MAX_DURATION_MINUTES);
    expect(ticks[1] - ticks[0]).toBe(5);
  });

  it('converte valor em posicao e posicao em valor', () => {
    expect(durationToRulerOffset(5, TICK)).toBe(0);
    expect(durationToRulerOffset(30, TICK)).toBe(60);
    expect(rulerOffsetToDuration(60, TICK)).toBe(30);
  });

  it('a posicao solta entre marcas cai na marca mais proxima', () => {
    expect(rulerOffsetToDuration(65, TICK)).toBe(30);
    expect(rulerOffsetToDuration(67, TICK)).toBe(35);
  });

  it('nao sai do intervalo aceito', () => {
    expect(rulerOffsetToDuration(-50, TICK)).toBe(MIN_DURATION_MINUTES);
    expect(rulerOffsetToDuration(999999, TICK)).toBe(MAX_DURATION_MINUTES);
  });
});

describe('getInitialCustomDuration', () => {
  it('traz o ajuste salvo para a edicao', () => {
    expect(getInitialCustomDuration({ durationMinutes: 30, hasCustomDuration: true })).toBe(30);
  });

  it('ignora a duracao efetiva quando ela e o padrao', () => {
    expect(getInitialCustomDuration({ durationMinutes: 40, hasCustomDuration: false })).toBeNull();
  });

  it('trata agendamento anterior ao ajuste como padrao', () => {
    expect(getInitialCustomDuration({ startAt: '2026-06-01T14:00:00.000Z' })).toBeNull();
  });
});

describe('calculateEndAt', () => {
  it('soma os minutos ao inicio', () => {
    expect(calculateEndAt(new Date('2026-06-01T14:00:00.000Z'), 30))
      .toEqual(new Date('2026-06-01T14:30:00.000Z'));
  });
});
