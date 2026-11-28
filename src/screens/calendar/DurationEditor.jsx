import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import colors from '../../constants/colors';
import {
  DURATION_STEP_MINUTES,
  MAX_DURATION_MINUTES,
  MIN_DURATION_MINUTES,
  calculateEndAt,
  clampDuration,
  durationToRulerOffset,
  formatRulerLabel,
  getRulerTicks,
  parseTypedDuration,
  rulerOffsetToDuration,
} from './appointmentDuration';

const TICK_SPACING = 12;
const RULER_HEIGHT = 56;
const LABEL_WIDTH = 40;
// Rede de seguranca caso a plataforma nao avise o fim da rolagem.
const COMMIT_DELAY_MS = 150;
const RULER_TICKS = getRulerTicks();
const RULER_CONTENT_WIDTH = RULER_TICKS.length * TICK_SPACING;

const tickCenter = (minutes) => (
  ((minutes - MIN_DURATION_MINUTES) / DURATION_STEP_MINUTES) * TICK_SPACING + TICK_SPACING / 2
);

// As 144 marcas nunca mudam; ficam fora da renderizacao de cada valor novo.
const RulerScale = memo(() => (
  <View style={styles.scale}>
    {RULER_TICKS.map((minutes) => {
      const isHalfHour = minutes % 30 === 0;
      const isQuarter = minutes % 15 === 0;

      return (
        <View
          key={minutes}
          style={[
            styles.tick,
            isQuarter && styles.tickQuarter,
            isHalfHour && styles.tickHalfHour,
            { left: tickCenter(minutes) - 1 },
          ]}
        />
      );
    })}
    {RULER_TICKS.filter((minutes) => minutes % 30 === 0).map((minutes) => (
      <Text
        key={`label-${minutes}`}
        style={[styles.tickLabel, { left: tickCenter(minutes) - LABEL_WIDTH / 2 }]}
        numberOfLines={1}
      >
        {formatRulerLabel(minutes)}
      </Text>
    ))}
  </View>
));

// Ajuste da duracao de um atendimento: a barrinha para o dia a dia (arrasta
// para os lados, de 5 em 5 min) e o campo para quando ela ja sabe o numero.
// A barrinha e uma regua com ScrollView nativo: rola macia dentro do modal e
// nao precisa de modulo nativo novo, entao chega por OTA.
// `showRuler` vem da escolha da dona em Configuracoes: "so digitar" esconde a
// regua e o campo ja abre com o teclado.
const DurationEditor = ({
  value,
  defaultMinutes,
  startAt,
  formatTime,
  onChange,
  showRuler = true,
}) => {
  const scrollRef = useRef(null);
  const [rulerWidth, setRulerWidth] = useState(0);
  // O valor que aparece enquanto a regua rola. So vai para o formulario quando
  // a rolagem termina, para a tela inteira nao redesenhar a cada marca.
  const [liveValue, setLiveValue] = useState(value);
  const liveValueRef = useRef(value);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const commitTimerRef = useRef(null);
  // Rolagem feita pelo codigo (abrir, digitar, voltar ao padrao) nao pode
  // virar valor: um 32 digitado cairia na marca do 30.
  const isProgrammaticScrollRef = useRef(true);
  // Enquanto o dedo esta na regua (ou ela ainda desliza), o gesto manda: nada
  // grava no formulario nem reposiciona a regua por fora.
  const isDraggingRef = useRef(false);
  const isMomentumRef = useRef(false);
  const isTypingRef = useRef(false);
  const inputRef = useRef(null);
  // Arrastar a regua com o teclado aberto descarta o que estava sendo digitado.
  const skipNextBlurRef = useRef(false);
  const [draft, setDraft] = useState(String(value));
  const [typingError, setTypingError] = useState('');
  // Fixo de proposito: um contentOffset que muda a cada renderizacao faz a
  // regua pular no meio do arraste. Depois de montada, quem posiciona e o
  // scrollTo.
  const [initialOffset] = useState(() => ({ x: durationToRulerOffset(value, TICK_SPACING), y: 0 }));

  onChangeRef.current = onChange;

  const scrollToValue = useCallback((minutes) => {
    isProgrammaticScrollRef.current = true;
    scrollRef.current?.scrollTo({ x: durationToRulerOffset(minutes, TICK_SPACING), animated: false });
  }, []);

  const showLiveValue = useCallback((minutes) => {
    liveValueRef.current = minutes;
    setLiveValue(minutes);

    if (!isTypingRef.current) {
      setDraft(String(minutes));
    }
  }, []);

  // Valor mudou por fora: digitado, voltar ao padrao, outra selecao de servicos.
  useEffect(() => {
    valueRef.current = value;

    if (isDraggingRef.current || isMomentumRef.current) {
      return;
    }

    if (value !== liveValueRef.current) {
      showLiveValue(value);
      scrollToValue(value);
    }
  }, [scrollToValue, showLiveValue, value]);

  useEffect(() => () => clearTimeout(commitTimerRef.current), []);

  const commitLiveValue = useCallback(() => {
    clearTimeout(commitTimerRef.current);
    commitTimerRef.current = null;

    if (liveValueRef.current !== valueRef.current) {
      onChangeRef.current(liveValueRef.current);
    }
  }, []);

  // Fim do deslize, avisado pela plataforma ou deduzido pelo timer.
  const settleRuler = useCallback(() => {
    isMomentumRef.current = false;
    commitLiveValue();
  }, [commitLiveValue]);

  const handleScroll = useCallback((event) => {
    if (isProgrammaticScrollRef.current) {
      return;
    }

    const minutes = rulerOffsetToDuration(event.nativeEvent.contentOffset.x, TICK_SPACING);
    if (minutes !== liveValueRef.current) {
      showLiveValue(minutes);
    }

    // Com o dedo na regua nao grava: so ao soltar. O timer cobre a plataforma
    // que nao avisar o fim do deslize.
    clearTimeout(commitTimerRef.current);
    if (!isDraggingRef.current) {
      commitTimerRef.current = setTimeout(settleRuler, COMMIT_DELAY_MS);
    }
  }, [settleRuler, showLiveValue]);

  const handleScrollEndDrag = useCallback(() => {
    isDraggingRef.current = false;
    commitLiveValue();
  }, [commitLiveValue]);

  const handleMomentumScrollBegin = useCallback(() => {
    isMomentumRef.current = true;
  }, []);

  const handleScrollBeginDrag = useCallback(() => {
    isProgrammaticScrollRef.current = false;
    isDraggingRef.current = true;
    isMomentumRef.current = false;
    clearTimeout(commitTimerRef.current);
    setTypingError('');

    // Com o teclado aberto, quem manda passa a ser a regua.
    if (isTypingRef.current) {
      isTypingRef.current = false;
      skipNextBlurRef.current = true;
      setDraft(String(liveValueRef.current));
      inputRef.current?.blur();
    }
  }, []);

  // Cada tecla que forma um valor valido ja vale, como no campo do sinal: o
  // teclado numerico do iPhone nao tem "ok", e tocar em Confirmar com o campo
  // ainda em foco nao pode perder o que ela digitou.
  const handleTypedChange = (text) => {
    const digits = text.replace(/\D/g, '').slice(0, 3);

    // Tecla que passa de 12 h nao entra: o campo fica no ultimo valor aceito e
    // avisa na hora, em vez de gravar um prefixo (80 de um 800) sem ela ver.
    if (digits && Number(digits) > MAX_DURATION_MINUTES) {
      setTypingError(`O máximo é ${MAX_DURATION_MINUTES / 60} h.`);
      return;
    }

    const result = parseTypedDuration(digits);
    setDraft(digits);

    if (!result.error) {
      setTypingError('');
      onChangeRef.current(result.minutes);
    }
  };

  // Ao sair do campo, ele volta a mostrar o valor que esta valendo, e avisa se o
  // ultimo numero digitado nao era aceito.
  const handleTypedBlur = () => {
    isTypingRef.current = false;

    if (skipNextBlurRef.current) {
      skipNextBlurRef.current = false;
      return;
    }

    const result = parseTypedDuration(draft);
    setTypingError(result.error || '');
    setDraft(String(liveValueRef.current));
  };

  const stepBy = (delta) => {
    onChangeRef.current(clampDuration(liveValueRef.current + delta));
  };

  const isAdjusted = liveValue !== defaultMinutes;
  const sidePadding = Math.max(rulerWidth / 2 - TICK_SPACING / 2, 0);

  return (
    <View style={styles.container}>
      <View style={styles.readoutRow}>
        <Text style={styles.readoutValue}>
          {liveValue} min
          {isAdjusted && <Text style={styles.readoutAdjusted}> · ajustado</Text>}
        </Text>
        <Text style={styles.readoutRange}>
          {formatTime(startAt)} → {formatTime(calculateEndAt(startAt, liveValue))}
        </Text>
      </View>

      {showRuler && (
        <View
          style={styles.ruler}
          onLayout={(event) => setRulerWidth(event.nativeEvent.layout.width)}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Duração do atendimento"
          accessibilityValue={{ text: `${liveValue} minutos` }}
          accessibilityActions={[
            { name: 'increment', label: `Aumentar ${DURATION_STEP_MINUTES} minutos` },
            { name: 'decrement', label: `Diminuir ${DURATION_STEP_MINUTES} minutos` },
          ]}
          onAccessibilityAction={(event) => {
            stepBy(event.nativeEvent.actionName === 'increment' ? DURATION_STEP_MINUTES : -DURATION_STEP_MINUTES);
          }}
        >
          {rulerWidth > 0 && (
            <ScrollView
              ref={scrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToInterval={TICK_SPACING}
              decelerationRate="fast"
              contentOffset={initialOffset}
              contentContainerStyle={{ paddingHorizontal: sidePadding }}
              onContentSizeChange={() => scrollToValue(liveValueRef.current)}
              onScrollBeginDrag={handleScrollBeginDrag}
              onScroll={handleScroll}
              onScrollEndDrag={handleScrollEndDrag}
              onMomentumScrollBegin={handleMomentumScrollBegin}
              onMomentumScrollEnd={settleRuler}
              scrollEventThrottle={16}
              keyboardShouldPersistTaps="handled"
            >
              <RulerScale />
            </ScrollView>
          )}
          <View pointerEvents="none" style={styles.pointer} />
        </View>
      )}

      <View style={styles.typeRow}>
        <View style={styles.typeField}>
          <Text style={styles.typeLabel}>Digitar</Text>
          <TextInput
            ref={inputRef}
            style={styles.typeInput}
            value={draft}
            autoFocus={!showRuler}
            onFocus={() => {
              isTypingRef.current = true;
              skipNextBlurRef.current = false;
              setTypingError('');
            }}
            onChangeText={handleTypedChange}
            onBlur={handleTypedBlur}
            keyboardType="number-pad"
            returnKeyType="done"
            maxLength={3}
            selectTextOnFocus
            accessibilityLabel="Duração em minutos"
          />
          <Text style={styles.typeLabel}>min</Text>
        </View>
        {isAdjusted && (
          <TouchableOpacity
            style={styles.resetButton}
            onPress={() => onChangeRef.current(defaultMinutes)}
            accessibilityRole="button"
            accessibilityLabel={`Voltar à duração padrão de ${defaultMinutes} minutos`}
          >
            <Text style={styles.resetText}>voltar ao padrão ({defaultMinutes} min)</Text>
          </TouchableOpacity>
        )}
      </View>
      {Boolean(typingError) && <Text style={styles.errorText}>{typingError}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 8,
  },
  readoutRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  readoutValue: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
  },
  readoutAdjusted: {
    color: colors.darkGray,
    fontSize: 13,
    fontWeight: '400',
  },
  readoutRange: {
    color: colors.darkGray,
    fontSize: 13,
  },
  ruler: {
    marginTop: 8,
    height: RULER_HEIGHT,
    borderRadius: 8,
    backgroundColor: colors.inputBackground,
    overflow: 'hidden',
  },
  scale: {
    width: RULER_CONTENT_WIDTH,
    height: RULER_HEIGHT,
  },
  tick: {
    position: 'absolute',
    top: 0,
    width: 2,
    height: 10,
    borderRadius: 1,
    backgroundColor: colors.lightGray,
  },
  tickQuarter: {
    height: 16,
    backgroundColor: colors.darkGray,
  },
  tickHalfHour: {
    height: 22,
    backgroundColor: colors.text,
  },
  tickLabel: {
    position: 'absolute',
    top: 28,
    width: LABEL_WIDTH,
    textAlign: 'center',
    color: colors.darkGray,
    fontSize: 11,
  },
  pointer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '50%',
    width: 2,
    marginLeft: -1,
    borderRadius: 1,
    backgroundColor: colors.primary,
  },
  typeRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  typeField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  typeLabel: {
    color: colors.darkGray,
    fontSize: 13,
  },
  typeInput: {
    minWidth: 64,
    height: 38,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.white,
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  resetButton: {
    paddingVertical: 6,
  },
  resetText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  errorText: {
    marginTop: 6,
    color: colors.error,
    fontSize: 12,
  },
});

export default DurationEditor;
