import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import colors from '../constants/colors';

// Bloco retratil (#159, padrao planejado na #156): comeca fechado e so mostra
// o conteudo depois de tocar, como as telas de ajustes do iPhone e do Android.
// A linha inteira e o botao, com seta visivel e 44pt ou mais, para uma usuaria
// leiga achar sem explicacao. O estado aberto nao e guardado: abre fechado.
//
// `keepMounted`: depois de aberto uma vez, o conteudo fica montado (so
// escondido) ao fechar. Serve para nao perder o que ela digitou e nao salvou.
const CollapsibleSection = ({
  title,
  icon = null,
  summary = null,
  keepMounted = false,
  initiallyExpanded = false,
  children,
}) => {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const [hasOpened, setHasOpened] = useState(initiallyExpanded);

  const toggle = () => {
    setExpanded((current) => !current);
    setHasOpened(true);
  };

  const shouldRenderContent = expanded || (keepMounted && hasOpened);

  return (
    <View>
      <TouchableOpacity
        style={styles.header}
        onPress={toggle}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={summary ? `${title}, ${summary}` : title}
        accessibilityHint={expanded ? 'Toque para esconder as opções' : 'Toque para mostrar as opções'}
      >
        {icon ? <Ionicons name={icon} size={18} color={colors.primary} /> : null}
        <View style={styles.headerText}>
          <Text style={styles.title}>{title}</Text>
          {summary ? <Text style={styles.summary}>{summary}</Text> : null}
        </View>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={colors.primary}
        />
      </TouchableOpacity>

      {shouldRenderContent ? (
        <View style={expanded ? styles.content : styles.hidden}>
          {children}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: 'rgba(165, 133, 102, 0.12)',
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  summary: {
    marginTop: 2,
    fontSize: 12,
    color: colors.darkGray,
  },
  content: {
    paddingHorizontal: 2,
  },
  hidden: {
    display: 'none',
  },
});

export default CollapsibleSection;
