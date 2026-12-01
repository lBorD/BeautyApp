import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import colors from '../../constants/colors';
import { getBarHeight, getChartMax } from './financeMetrics';

const CHART_HEIGHT = 128;
const PREVIOUS_YEAR_COLOR = 'rgba(165, 133, 102, 0.28)';
const SELECTED_BACKGROUND = 'rgba(165, 133, 102, 0.1)';

// Grafico de barras so com View (#84): sem biblioteca nativa, sai por OTA.
// Cada mes tem duas barras, o ano anterior (clara) e o escolhido (cheia). Mes
// que ainda vai chegar aparece mais claro, porque e so o que ja foi agendado.
const MonthlyBarChart = ({
  entries,
  metric,
  year,
  selectedMonthIndex,
  onSelectMonth,
  formatValue,
}) => {
  const max = getChartMax(entries, metric.key);

  return (
    <View>
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, { backgroundColor: colors.primary }]} />
          <Text style={styles.legendText}>{year}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, { backgroundColor: PREVIOUS_YEAR_COLOR }]} />
          <Text style={styles.legendText}>{year - 1}</Text>
        </View>
        <Text style={styles.legendHint}>mais claro = previsto</Text>
      </View>

      <View style={styles.chartRow}>
        {entries.map((entry) => {
          const currentValue = entry.current[metric.key];
          const previousValue = entry.previous[metric.key];
          const isSelected = entry.monthIndex === selectedMonthIndex;
          const isFuture = entry.phase === 'future';

          return (
            <TouchableOpacity
              key={entry.monthIndex}
              style={[styles.monthColumn, isSelected && styles.monthColumnSelected]}
              onPress={() => onSelectMonth(entry.monthIndex)}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${entry.longLabel}: ${year} ${formatValue(currentValue)}, ${year - 1} ${formatValue(previousValue)}${isFuture ? ', previsto' : ''}`}
            >
              <View style={styles.barsArea}>
                <View
                  style={[
                    styles.bar,
                    { height: getBarHeight(previousValue, max, CHART_HEIGHT), backgroundColor: PREVIOUS_YEAR_COLOR },
                  ]}
                />
                <View
                  style={[
                    styles.bar,
                    { height: getBarHeight(currentValue, max, CHART_HEIGHT), backgroundColor: colors.primary },
                    isFuture && styles.barForecast,
                  ]}
                />
              </View>
              <Text style={[styles.monthLabel, isSelected && styles.monthLabelSelected]}>
                {entry.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendSwatch: {
    width: 10,
    height: 10,
    borderRadius: 2,
  },
  legendText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  legendHint: {
    fontSize: 11,
    color: colors.darkGray,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  monthColumn: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 6,
    paddingBottom: 4,
    borderRadius: 8,
  },
  monthColumnSelected: {
    backgroundColor: SELECTED_BACKGROUND,
  },
  barsArea: {
    height: CHART_HEIGHT,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
  },
  bar: {
    width: 7,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  barForecast: {
    opacity: 0.45,
  },
  monthLabel: {
    marginTop: 4,
    fontSize: 10,
    color: colors.darkGray,
  },
  monthLabelSelected: {
    color: colors.secondary,
    fontWeight: '800',
  },
});

export default MonthlyBarChart;
