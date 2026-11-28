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
const DurationEditor = ({
  value,
  defaultMinutes,
  startAt,
  formatTime,
  onChange,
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
  const isTypingRef = useRef(false);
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

  const handleScroll = useCallback((event) => {
    if (isProgrammaticScrollRef.current) {
      return;
    }

    const minutes = rulerOffsetToDuration(event.nativeEvent.contentOffset.x, TICK_SPACING);
    if (minutes !== liveValueRef.current) {
      showLiveValue(minutes);
    }

    clearTimeout(commitTimerRef.current);
    commitTimerRef.current = setTimeout(commitLiveValue, COMMIT_DELAY_MS);
  }, [commitLiveValue, showLiveValue]);

  const handleScrollBeginDrag = useCallback(() => {
    isProgrammaticScrollRef.current = false;
    setTypingError('');
  }, []);

  const handleTypedSubmit = () => {
    isTypingRef.current = false;
    const result = parseTypedDuration(draft);

    if (result.error) {
      setTypingError(result.error);
      setDraft(String(liveValueRef.current));
      return;
    }

    setTypingError('');
    onChangeRef.current(result.minutes);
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
            onScrollEndDrag={commitLiveValue}
            onMomentumScrollEnd={commitLiveValue}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
          >
            <RulerScale />
          </ScrollView>
        )}
        <View pointerEvents="none" style={styles.pointer} />
      </View>

      <View style={styles.typeRow}>
        <View style={styles.typeField}>
          <Text style={styles.typeLabel}>Digitar</Text>
          <TextInput
            style={styles.typeInput}
            value={draft}
            onFocus={() => {
              isTypingRef.current = true;
              setTypingError('');
            }}
            onChangeText={(text) => setDraft(text.replace(/\D/g, '').slice(0, 3))}
            onBlur={handleTypedSubmit}
            onSubmitEditing={handleTypedSubmit}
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
