import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Plus, XCircle } from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
export { buildPlannedVisitStops } from '@/utils/visits';

export interface StopInputItem {
  locationName: string;
  taskTitle: string;
}

interface MultiStopRouteFieldsProps {
  startLocationName: string;
  onChangeStartLocation: (value: string) => void;
  stopInputs: StopInputItem[];
  onChangeStopInputs: (next: StopInputItem[]) => void;
  accentColor: string;
}

/**
 * Shared optional Multi-Stop Route planning section matching Web VisitsPage.tsx.
 * Kept strictly separate from actual GPS travel tracking.
 */
export const MultiStopRouteFields: React.FC<MultiStopRouteFieldsProps> = ({
  startLocationName,
  onChangeStartLocation,
  stopInputs,
  onChangeStopInputs,
  accentColor,
}) => {
  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Multi-Stop Route (Optional)</Text>
          <Text style={styles.subtitle}>
            Add start location & ordered stops for planned route reference
          </Text>
        </View>
        <Button
          label="Add Stop"
          size="sm"
          variant="outline"
          icon={<Plus size={12} color={accentColor} />}
          onPress={() => onChangeStopInputs([...stopInputs, { locationName: '', taskTitle: '' }])}
        />
      </View>

      <Input
        label="Start Location (Origin)"
        value={startLocationName}
        onChangeText={onChangeStartLocation}
        placeholder="e.g. Karimnagar"
      />

      {stopInputs.length > 0 ? (
        <View style={styles.stopList}>
          {stopInputs.map((stopVal, idx) => (
            <View key={`stop-row-${idx}`} style={styles.stopRow}>
              <Text style={styles.stopLabel}>Stop {idx + 1}</Text>
              <View style={{ flex: 1 }}>
                <Input
                  value={stopVal.locationName}
                  onChangeText={(txt) => {
                    const next = [...stopInputs];
                    next[idx] = { ...next[idx], locationName: txt };
                    onChangeStopInputs(next);
                  }}
                  placeholder={
                    idx === 0
                      ? 'Location (e.g. Vemulavada)'
                      : idx === 1
                        ? 'Location (e.g. Kondagattu)'
                        : 'Next location'
                  }
                />
              </View>
              <Pressable
                accessibilityLabel={`Remove Stop ${idx + 1}`}
                onPress={() => onChangeStopInputs(stopInputs.filter((_, i) => i !== idx))}
                style={styles.removeBtn}
              >
                <XCircle size={18} color={COLORS.dangerFg} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 12,
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceSubtle,
    gap: SPACING.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  subtitle: { fontSize: 10, color: COLORS.textMuted, marginTop: 1 },
  stopList: { gap: 8 },
  stopRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stopLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
    width: 46,
  },
  removeBtn: {
    padding: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
