import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AlertTriangle, Building2, CheckCircle2, Clock, MapPin, User, XCircle } from 'lucide-react-native';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { Input } from '@/components/ui/Input';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import {
  CALENDAR_OUTCOME_OPTIONS,
  findTimeSlotConflict,
  isValidCalendarTimeHHMM,
  isValidIsoDate,
  RESCHEDULE_DURATION_OPTIONS,
  UnifiedCalendarEvent,
} from '@/utils/calendar';
import { addMinutesToTime } from '@/utils/date';

interface EventDetailsSheetProps {
  event: UnifiedCalendarEvent | null;
  allEvents: UnifiedCalendarEvent[];
  onClose: () => void;
  canEdit: boolean;
  canEditTasks: boolean;
  allowedCustomerIds?: ReadonlySet<string>;
  allowedLeadIds?: ReadonlySet<string>;
  timeZone?: string;
  accent: string;
  onComplete: (event: UnifiedCalendarEvent, outcome: string, remarks: string) => void;
  onReschedule: (
    event: UnifiedCalendarEvent,
    date: string,
    startTime: string,
    durationMinutes: number,
    reason: string
  ) => void;
  onCancel: (event: UnifiedCalendarEvent, reason: string) => void;
}

type DetailMode = 'overview' | 'complete' | 'reschedule' | 'cancel';

export const EventDetailsSheet: React.FC<EventDetailsSheetProps> = ({
  event,
  allEvents,
  onClose,
  canEdit,
  canEditTasks,
  allowedCustomerIds,
  allowedLeadIds,
  timeZone,
  accent,
  onComplete,
  onReschedule,
  onCancel,
}) => {
  const router = useRouter();
  const [mode, setMode] = useState<DetailMode>('overview');
  const [outcome, setOutcome] = useState<string>(CALENDAR_OUTCOME_OPTIONS[0]);
  const [remarks, setRemarks] = useState('');
  const [reschedDate, setReschedDate] = useState('');
  const [reschedTime, setReschedTime] = useState('15:00');
  const [reschedDuration, setReschedDuration] = useState(45);
  const [reschedReason, setReschedReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!event) return;
    setMode('overview');
    setOutcome(event.outcome || CALENDAR_OUTCOME_OPTIONS[0]);
    setRemarks(event.outcomeRemarks || '');
    setReschedDate(event.date);
    setReschedTime(event.startTime);
    setReschedDuration(event.durationMinutes || 45);
    setReschedReason('');
    setCancelReason('');
    setConfirmCancelOpen(false);
    setSubmitting(false);
    setError('');
  }, [event?.id]);

  if (!event) return null;

  const isActionable =
    (event.source === 'task' ? canEditTasks : canEdit) &&
    !event.isLeave &&
    event.status !== 'Cancelled' &&
    event.status !== 'Completed';

  const canReschedule = isActionable;
  const canOpenCustomer = Boolean(
    event.customerId && (!allowedCustomerIds || allowedCustomerIds.has(event.customerId))
  );
  const canOpenLead = Boolean(
    event.leadId && (!allowedLeadIds || allowedLeadIds.has(event.leadId))
  );

  // Live overlap check excluding the event currently being rescheduled
  const rescheduleConflict =
    mode === 'reschedule' &&
    isValidIsoDate(reschedDate) &&
    isValidCalendarTimeHHMM(reschedTime)
      ? findTimeSlotConflict(
          allEvents,
          event.employeeId,
          reschedDate,
          reschedTime.trim(),
          reschedDuration,
          event.id
        )
      : null;

  return (
    <>
      <BottomSheet
        visible={Boolean(event)}
        title={event.title}
        subtitle={`${event.eventType} • ${event.date} ${event.startTime}–${event.endTime}`}
        onClose={() => {
          if (submitting) return;
          onClose();
        }}
      >
        {event.hasConflict ? (
          <View style={styles.conflictBox}>
            <AlertTriangle size={15} color={COLORS.dangerFg} />
            <View style={{ flex: 1 }}>
              <Text style={styles.conflictTitle}>Schedule Time Conflict</Text>
              <Text style={styles.conflictText}>
                Overlaps with: {(event.conflictWith ?? []).join(', ')}
              </Text>
            </View>
          </View>
        ) : null}

        <View style={styles.pillRow}>
          <StatusPill label={event.eventType} tone="info" hideDot />
          {event.priority ? (
            <StatusPill
              label={`${event.priority} Priority`}
              tone={event.priority === 'High' ? 'danger' : event.priority === 'Medium' ? 'warning' : 'neutral'}
              hideDot
            />
          ) : null}
          <StatusPill label={event.status} tone={mapStatusToTone(event.status)} />
        </View>

        {event.description ? <Text style={styles.desc}>{event.description}</Text> : null}

        <View style={styles.metaGrid}>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Assigned Employee</Text>
            <View style={styles.inlineRow}>
              <User size={12} color={COLORS.textMuted} />
              <Text style={styles.metaValue}>{event.employeeName}</Text>
            </View>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Duration</Text>
            <Text style={styles.metaValue}>
              {event.durationMinutes} mins ({event.startTime}–{event.endTime})
            </Text>
          </View>
          {event.customerName ? (
            <View style={[styles.metaCell, { width: '100%' }]}>
              <Text style={styles.metaLabel}>{event.leadId ? 'Lead' : 'Customer'}</Text>
              <View style={styles.inlineRow}>
                <Building2 size={12} color={COLORS.textMuted} />
                <Text style={styles.metaValue}>{event.customerName}</Text>
              </View>
            </View>
          ) : null}
          {event.location ? (
            <View style={[styles.metaCell, { width: '100%' }]}>
              <Text style={styles.metaLabel}>Location</Text>
              <View style={styles.inlineRow}>
                <MapPin size={12} color={COLORS.textMuted} />
                <Text style={styles.metaValue}>{event.location}</Text>
              </View>
            </View>
          ) : null}
          {event.reminderMinutes ? (
            <View style={styles.metaCell}>
              <Text style={styles.metaLabel}>Reminder</Text>
              <Text style={styles.metaValue}>{event.reminderMinutes} mins before</Text>
            </View>
          ) : null}
          {event.attendees && event.attendees.length > 0 ? (
            <View style={[styles.metaCell, { width: '100%' }]}>
              <Text style={styles.metaLabel}>Attendees</Text>
              <Text style={styles.metaValue}>{event.attendees.join(', ')}</Text>
            </View>
          ) : null}
          {event.outcome ? (
            <View style={[styles.metaCell, { width: '100%' }]}>
              <Text style={styles.metaLabel}>Outcome</Text>
              <Text style={[styles.metaValue, { color: COLORS.successFg }]}>{event.outcome}</Text>
            </View>
          ) : null}
          {event.outcomeRemarks ? (
            <View style={[styles.metaCell, { width: '100%' }]}>
              <Text style={styles.metaLabel}>Remarks</Text>
              <Text style={styles.metaValue}>{event.outcomeRemarks}</Text>
            </View>
          ) : null}
          {event.rescheduleReason ? (
            <View style={[styles.metaCell, { width: '100%' }]}>
              <Text style={styles.metaLabel}>Reschedule Reason</Text>
              <Text style={[styles.metaValue, { color: COLORS.infoFg }]}>{event.rescheduleReason}</Text>
            </View>
          ) : null}
          {event.cancelReason ? (
            <View style={[styles.metaCell, { width: '100%' }]}>
              <Text style={styles.metaLabel}>Cancellation Reason</Text>
              <Text style={[styles.metaValue, { color: COLORS.dangerFg }]}>{event.cancelReason}</Text>
            </View>
          ) : null}
        </View>

        {/* Contextual navigation links */}
        {mode === 'overview' ? (
          <View style={styles.linkRow}>
            {canOpenCustomer ? (
              <Button
                label="Open Customer"
                size="sm"
                variant="outline"
                onPress={() => {
                  const cid = event.customerId!;
                  onClose();
                  router.push(`/(app)/customers/${cid}`);
                }}
              />
            ) : null}
            {canOpenLead ? (
              <Button
                label="Open Lead"
                size="sm"
                variant="outline"
                onPress={() => {
                  const lid = event.leadId!;
                  onClose();
                  router.push(`/(app)/leads/${lid}`);
                }}
              />
            ) : null}
            {event.source === 'visit' ? (
              <Button
                label="Open Visits"
                size="sm"
                variant="outline"
                onPress={() => {
                  onClose();
                  router.push('/(app)/visits');
                }}
              />
            ) : null}
            {event.source === 'task' ? (
              <Button
                label="Open Tasks"
                size="sm"
                variant="outline"
                onPress={() => {
                  onClose();
                  router.push(`/(app)/tasks/${event.sourceId}` as any);
                }}
              />
            ) : null}
          </View>
        ) : null}

        {error ? <Text style={styles.error}>{error}</Text> : null}

        {/* Action buttons */}
        {mode === 'overview' && isActionable ? (
          <View style={styles.actionRow}>
            <Button
              label="Complete"
              size="sm"
              variant="success"
              icon={<CheckCircle2 size={14} color={COLORS.white} />}
              onPress={() => {
                setError('');
                setMode('complete');
              }}
            />
            {canReschedule ? (
              <Button
                label="Reschedule"
                size="sm"
                variant="outline"
                icon={<Clock size={14} color={COLORS.textPrimary} />}
                onPress={() => {
                  setError('');
                  setMode('reschedule');
                }}
              />
            ) : null}
            {event.source !== 'task' ? (
              <Button
                label="Cancel Event"
                size="sm"
                variant="danger"
                icon={<XCircle size={14} color={COLORS.white} />}
                onPress={() => {
                  setError('');
                  setMode('cancel');
                }}
              />
            ) : null}
          </View>
        ) : null}

        {/* Complete form */}
        {mode === 'complete' ? (
          <View style={styles.subForm}>
            <Text style={styles.subTitle}>Complete Event & Record Outcome</Text>
            <Text style={styles.label}>Outcome *</Text>
            <View style={styles.chips}>
              {CALENDAR_OUTCOME_OPTIONS.map((opt) => {
                const active = outcome === opt;
                return (
                  <Pressable
                    key={opt}
                    onPress={() => setOutcome(opt)}
                    style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                  >
                    <Text style={[styles.chipText, active && { color: COLORS.white }]}>{opt}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Input
              label="Remarks"
              placeholder="Summary of meeting or follow-up outcome..."
              value={remarks}
              onChangeText={setRemarks}
              multiline
              containerStyle={{ marginTop: 10 }}
            />
            <View style={styles.subActions}>
              <Button label="Back" size="sm" variant="outline" onPress={() => setMode('overview')} />
              <Button
                label={submitting ? 'Saving…' : 'Save Completion'}
                size="sm"
                variant="success"
                disabled={submitting}
                onPress={() => {
                  if (submitting) return;
                  setSubmitting(true);
                  try {
                    onComplete(event, outcome, remarks.trim());
                    onClose();
                  } finally {
                    setSubmitting(false);
                  }
                }}
              />
            </View>
          </View>
        ) : null}

        {/* Reschedule form */}
        {mode === 'reschedule' ? (
          <View style={styles.subForm}>
            <Text style={styles.subTitle}>Reschedule Event</Text>
            {rescheduleConflict ? (
              <View style={styles.warnBox}>
                <AlertTriangle size={14} color={COLORS.warningFg} />
                <Text style={styles.warnText}>
                  Overlap warning: "{rescheduleConflict.title}" ({rescheduleConflict.startTime}–{rescheduleConflict.endTime})
                </Text>
              </View>
            ) : null}
            <Text style={styles.label}>New Date *</Text>
            <DatePickerField
              value={reschedDate}
              onChange={setReschedDate}
              allowClear={false}
              accentColor={accent}
              timeZone={timeZone}
              accessibilityLabel="New event date"
            />
            <Input
              label="Start Time (HH:MM) *"
              value={reschedTime}
              onChangeText={(val) => {
                setReschedTime(val);
                if (error) setError('');
              }}
              placeholder="15:00"
              containerStyle={{ marginTop: 10 }}
            />
            <Text style={styles.label}>Duration</Text>
            <View style={styles.chips}>
              {RESCHEDULE_DURATION_OPTIONS.map((m) => {
                const active = reschedDuration === m;
                return (
                  <Pressable
                    key={m}
                    onPress={() => setReschedDuration(m)}
                    style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                  >
                    <Text style={[styles.chipText, active && { color: COLORS.white }]}>{m}m</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.endPreview}>
              Ends at{' '}
              {isValidCalendarTimeHHMM(reschedTime)
                ? addMinutesToTime(reschedTime.trim(), reschedDuration)
                : '--:--'}
            </Text>
            <Input
              label="Reschedule Reason *"
              value={reschedReason}
              onChangeText={(v) => {
                setReschedReason(v);
                if (error) setError('');
              }}
              placeholder="e.g. Client requested afternoon slot..."
              multiline
              containerStyle={{ marginTop: 8 }}
            />
            <View style={styles.subActions}>
              <Button label="Back" size="sm" variant="outline" onPress={() => setMode('overview')} />
              <Button
                label={submitting ? 'Saving…' : 'Confirm Reschedule'}
                size="sm"
                accentColor={accent}
                disabled={submitting}
                onPress={() => {
                  if (submitting) return;
                  if (!isValidIsoDate(reschedDate.trim())) {
                    setError('Please select a valid reschedule date.');
                    return;
                  }
                  if (!isValidCalendarTimeHHMM(reschedTime)) {
                    setError('Enter a valid start time in 24-hour HH:MM format (00:00–23:59).');
                    return;
                  }
                  if (!reschedReason.trim()) {
                    setError('Please enter a reschedule reason.');
                    return;
                  }
                  setSubmitting(true);
                  try {
                    onReschedule(
                      event,
                      reschedDate.trim(),
                      reschedTime.trim(),
                      reschedDuration,
                      reschedReason.trim()
                    );
                    onClose();
                  } finally {
                    setSubmitting(false);
                  }
                }}
              />
            </View>
          </View>
        ) : null}

        {/* Cancel form with confirmation step */}
        {mode === 'cancel' ? (
          <View style={styles.subForm}>
            <Text style={styles.subTitle}>Cancel Event</Text>
            <Input
              label="Cancellation Reason *"
              value={cancelReason}
              onChangeText={(v) => {
                setCancelReason(v);
                if (error) setError('');
              }}
              placeholder="Enter reason for cancelling..."
              multiline
            />
            <View style={styles.subActions}>
              <Button label="Back" size="sm" variant="outline" onPress={() => setMode('overview')} />
              <Button
                label="Continue to Cancel"
                size="sm"
                variant="danger"
                onPress={() => {
                  if (!cancelReason.trim()) {
                    setError('Please enter a cancellation reason.');
                    return;
                  }
                  setConfirmCancelOpen(true);
                }}
              />
            </View>
          </View>
        ) : null}
      </BottomSheet>

      <ConfirmDialog
        visible={confirmCancelOpen}
        title="Cancel Scheduled Event?"
        description={`Are you sure you want to cancel "${event.title}"? Status will update to Cancelled.`}
        confirmLabel="Yes, Cancel Event"
        destructive
        onCancel={() => setConfirmCancelOpen(false)}
        onConfirm={() => {
          if (submitting) return;
          setConfirmCancelOpen(false);
          setSubmitting(true);
          try {
            onCancel(event, cancelReason.trim());
            onClose();
          } finally {
            setSubmitting(false);
          }
        }}
      />
    </>
  );
};

const styles = StyleSheet.create({
  conflictBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    marginBottom: 10,
  },
  conflictTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.dangerFg },
  conflictText: { fontSize: 11, color: COLORS.dangerFg, marginTop: 2 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  desc: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, lineHeight: 18, marginBottom: 10 },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  metaCell: {
    width: '48%',
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  metaLabel: { fontSize: 10, fontWeight: '600', color: COLORS.textMuted, textTransform: 'uppercase' },
  metaValue: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary, marginTop: 2, flexShrink: 1 },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  linkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  error: {
    color: COLORS.dangerFg,
    backgroundColor: COLORS.dangerSoft,
    padding: 8,
    borderRadius: RADIUS.md,
    fontSize: FONT_SIZE.xs,
    marginBottom: 8,
  },
  subForm: {
    marginTop: 8,
    padding: 12,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceSubtle,
  },
  subTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary, marginBottom: 6 },
  label: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textHeading, marginTop: 8, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  endPreview: { fontSize: 11, color: COLORS.textMuted, marginTop: 6, fontWeight: '600' },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.warningSoft,
    marginBottom: 8,
  },
  warnText: { fontSize: 11, fontWeight: '700', color: COLORS.warningFg, flex: 1 },
  subActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 14 },
});
