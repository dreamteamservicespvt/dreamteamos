import { isServiceJob } from "@/utils/serviceJob";
import { useState, useMemo, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import JoinedLine from '@/components/team/JoinedLine';
import { useTeamProfiles } from '@/hooks/useTeamProfiles';
import AgreementListForMember from '@/components/agreement/AgreementListForMember';
import type { DateRange } from 'react-day-picker';
import {
  ArrowLeft, BarChart3, ClipboardList, Trash2, CheckCircle2, Edit3, Loader2,
  Pencil, X, Save, Undo2, Search, Copy, Check, MessageCircle, MessagesSquare
} from 'lucide-react';
import { doc, updateDoc, deleteDoc, serverTimestamp, query, where, getDocs, collection } from 'firebase/firestore';
import { db } from '@/services/firebase';
import { sendNotification } from '@/services/notifications';
import { useAuthStore } from '@/store/authStore';
import { useFirestoreCollection } from '@/hooks/useFirestore';
import { useViewMode } from '@/hooks/useViewMode';
import ViewToggle from '@/components/common/ViewToggle';
import RequirementsShareModal from '@/components/work/RequirementsShareModal';
import ShareChatModal from '@/components/order-chat/ShareChatModal';
import StaffOrderChat from '@/components/order-chat/StaffOrderChat';
import SaleDeletedBanner from '@/components/work/SaleDeletedBanner';
import { deleteOrderChat, ensureOrderChat, lockOrderChat, reopenOrderChat, detachAssignmentFromChat } from '@/services/orderChat';
import { orderChatIdOf } from '@/utils/orderChatId';
import { useOrderChatUnread } from '@/hooks/useOrderChat';
import { attireLabel, buildAssignmentRequirementsMessage } from '@/utils/adRequirement';
import { useAssignmentBrief } from '@/hooks/useAssignmentBrief';
import { getCharacterPack } from '@/services/characterPacks';
import { unassignWork } from '@/services/workAssign';
import { verifyAssignments as verifyWorkAssignments } from '@/services/workVerify';
import { useToast } from '@/hooks/use-toast';
import SpecialCategoryFields from '@/components/work/SpecialCategoryFields';
import ModelAttireFields from '@/components/work/ModelAttireFields';
import PosterSpecFields from '@/components/work/PosterSpecFields';
import PosterSpecChips from '@/components/work/PosterSpecChips';
import { briefEditFieldsOf, briefPatch, categoryDependentPatch, posterEditFieldsOf } from '@/utils/assignmentEdit';
import AssignmentBriefFields from '@/components/work/AssignmentBriefFields';
import { categorySwitch } from '@/utils/adRequirement';
import { isPosterCategory, DEFAULT_POSTER_PRICE, assignmentSizeLabel } from '@/utils/posterSpec';
import ReassignWork from '@/components/work/ReassignWork';
import DurationPicker from '@/components/work/DurationPicker';
import {
  DURATIONS, END_CREDITS_SECONDS, getClipCount, hasPoster, priceForClips,
} from '@/utils/assignmentDuration';
import { formatDate, formatTime } from '@/utils/formatters';
import { formatPhoneDisplay, getWhatsAppUrl, normalizePhone } from '@/utils/phone';
import { format, subDays, startOfDay } from 'date-fns';
import DashboardDateRangePicker from '@/components/dashboard/DateRangePicker';
import type { WorkAssignment, AppUser } from '@/types';
import { AttireType, ModelGender, ATTIRE_OPTIONS_BY_GENDER } from '@/types/aiPlatform';
import { assignedOnDay } from '@/utils/assignmentDays';
import { workCountsOn } from '@/utils/workDates';
import { useToday } from '@/hooks/useToday';
import { formatDateRangeLabel, isDateWithinRange, normalizeDateRange, parseQueryDate, parseQueryDateRange } from '@/utils/dateRange';

const ASSIGNMENT_LANGUAGE_OPTIONS = ['Telugu', 'English', 'Hindi', 'Kannada', 'Custom'] as const;

const statusColors: Record<string, string> = {
  assigned: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  in_progress: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400',
  completed: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  verified: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  editing: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400',
};

const VALID_STATUS_FILTERS = ['all', 'assigned', 'in_progress', 'completed', 'verified', 'editing'] as const;

function isValidDayFilter(value: string | null): value is string {
  return value === 'all' || (typeof value === 'string' && /^[0-4]$/.test(value));
}

export default function TeamLeaderMemberAssignments() {
  const { memberId } = useParams<{ memberId: string }>();
  const hrProfiles = useTeamProfiles(useMemo(() => (memberId ? [memberId] : []), [memberId]));
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentUser = useAuthStore((s) => s.user);
  const { data: allUsers, loading: usersLoading } = useFirestoreCollection<AppUser>('users');
  const { data: allAssignments, loading: assignmentsLoading } = useFirestoreCollection<WorkAssignment>('work_assignments');

  const [searchQuery, setSearchQuery] = useState('');
  const [view, setView] = useViewMode('member-assignments');
  /** The assignment whose requirements message is open for re-sharing. */
  const [shareAssignment, setShareAssignment] = useState<WorkAssignment | null>(null);
  // The sale's business info for the job being shared — off the job, or its order for older jobs.
  const shareBrief = useAssignmentBrief(shareAssignment);
  /** The client chat being handed over, and the one being read. */
  const [shareChatFor, setShareChatFor] = useState<WorkAssignment | null>(null);
  const [openChatFor, setOpenChatFor] = useState<WorkAssignment | null>(null);
  const chatState = useOrderChatUnread(currentUser?.uid);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [dayFilter, setDayFilter] = useState<string>('all');
  const [selectedRange, setSelectedRange] = useState<DateRange | undefined>(undefined);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    category: string; duration: string; businessName: string; businessWhatsapp: string;
    modelGender: ModelGender; attireType: AttireType; customAttire: string; aspectRatio: '9:16' | '16:9'; language: string; customLanguage: string;
    characterPack: string; realLocationProvided: boolean; customCharacter: string;
    /** Poster jobs — see utils/assignmentEdit. */
    posterSize: string; posterStyle: string; posterCount: number; festival: string;
    /** The client's brief — see components/work/AssignmentBriefFields. */
    businessInfo: string; businessAddress: string; requirementNotes: string;
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ type: 'delete' | 'sendback' | 'unassign'; id: string; assignedTo?: string; title: string; orderId?: string | null } | null>(null);
  const [unassigning, setUnassigning] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const [verifyingAll, setVerifyingAll] = useState(false);
  const [verifyDialog, setVerifyDialog] = useState<{ mode: 'single' | 'all'; items: WorkAssignment[] } | null>(null);
  const { toast } = useToast();

  const member = useMemo(() => allUsers.find(u => u.uid === memberId), [allUsers, memberId]);

  useEffect(() => {
    const statusParam = searchParams.get('status');
    if (statusParam && VALID_STATUS_FILTERS.includes(statusParam as typeof VALID_STATUS_FILTERS[number])) {
      setStatusFilter(statusParam);
    } else {
      setStatusFilter('all');
    }

    const parsedRange = parseQueryDateRange(searchParams.get('from'), searchParams.get('to'));
    if (parsedRange?.from) {
      setSelectedRange(parsedRange);
      setDayFilter('all');
      return;
    }

    const parsedDate = parseQueryDate(searchParams.get('date'));
    if (parsedDate) {
      setSelectedRange({ from: parsedDate, to: parsedDate });
      setDayFilter('all');
      return;
    }

    setSelectedRange(undefined);
    const dayParam = searchParams.get('day');
    setDayFilter(isValidDayFilter(dayParam) ? dayParam : 'all');
  }, [searchParams, memberId]);

  const todayStr = useToday();
  const recentDays = useMemo(() => {
    const days: { date: Date; dateStr: string; label: string }[] = [];
    for (let i = 0; i < 5; i++) {
      const d = subDays(new Date(), i);
      const today = startOfDay(new Date());
      const target = startOfDay(d);
      const diffMs = today.getTime() - target.getTime();
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      const label = diffDays === 0 ? 'Today' : diffDays === 1 ? 'Yesterday' : `${diffDays} days ago`;
      days.push({ date: startOfDay(d), dateStr: format(d, 'yyyy-MM-dd'), label });
    }
    return days;
    // Rebuilt when the day turns over, so "Today" on a page left open overnight is today.
  }, [todayStr]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const verifyId = searchParams.get('verify');
    if (verifyId && allAssignments.length > 0) {
      const assignmentToVerify = allAssignments.find(a => a.id === verifyId);
      if (assignmentToVerify) {
        setVerifyDialog({ mode: 'single', items: [assignmentToVerify] });
      }
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('verify');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, allAssignments, setSearchParams]);

  const memberAssignments = useMemo(() => {
    let result = allAssignments.filter(a => a.assignedTo === memberId);
    if (statusFilter !== 'all') result = result.filter(a => a.status === statusFilter);
    if (selectedRange?.from) {
      result = result.filter(a => isDateWithinRange(workCountsOn(a), selectedRange));
    } else if (dayFilter !== 'all') {
      // That day's ads and nothing else: "Today" used to add every open ad of earlier days.
      const dayDateStr = recentDays[parseInt(dayFilter)]?.dateStr;
      if (dayDateStr) result = assignedOnDay(result, dayDateStr);
    }
    return result.sort((a, b) => (b.assignedAt?.seconds || 0) - (a.assignedAt?.seconds || 0));
  }, [allAssignments, memberId, statusFilter, selectedRange, dayFilter, recentDays]);

  const filteredAssignments = useMemo(() => {
    if (!searchQuery.trim()) return memberAssignments;
    const q = searchQuery.toLowerCase();
    return memberAssignments.filter(a =>
      (a.businessName || a.clientName)?.toLowerCase().includes(q) ||
      a.displayTitle?.toLowerCase().includes(q) ||
      a.uniqueId?.toLowerCase().includes(q) ||
      a.category?.toLowerCase().includes(q)
    );
  }, [memberAssignments, searchQuery]);


  const getMemberName = (uid: string) => allUsers.find(u => u.uid === uid)?.name || 'Unknown';

  /**
   * The shared verify, not a local copy of two of its three steps. The copy that used to live here
   * flipped the assignment and notified the member but never called `upsertClientOnWorkVerify`,
   * which is the step that flips the ORDER to "verified" and records the delivery on the client —
   * so work approved from this page stayed in the Orders queue's "Awaiting verify" column forever.
   */
  const verifyAssignments = async (items: WorkAssignment[]) => {
    if (!currentUser) return;
    await verifyWorkAssignments(items, currentUser.uid, getMemberName, currentUser);
  };

  const handleVerify = (assignment: WorkAssignment) => setVerifyDialog({ mode: 'single', items: [assignment] });
  const handleVerifyAll = (items: WorkAssignment[]) => { if (items.length) setVerifyDialog({ mode: 'all', items }); };

  const handleConfirmVerify = async () => {
    if (!verifyDialog || verifyDialog.items.length === 0) return;
    setVerifyingAll(true);
    try {
      await verifyAssignments(verifyDialog.items);
      setVerifyDialog(null);
    } catch (err) {
      // The one thing verifyAssignments throws: a linked Team Lead's own ads wait for the Tech Admin (2026-12-23).
      setVerifyDialog(null);
      toast({ title: "Your own ads were not verified", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
    } finally {
      setVerifyingAll(false);
    }
  };

  /**
   * Where this job's conversation lives — the ORDER's room for work that came from a sale, so the
   * seller's material carries over. See utils/orderChatId. Looked back up from the id because
   * these handlers are given an id rather than the record.
   */
  const chatIdFor = (assignmentId: string): string => {
    const assignment = allAssignments.find(a => a.id === assignmentId);
    return assignment ? orderChatIdOf(assignment) : assignmentId;
  };

  const handleSetEditing = async (assignmentId: string, assignedTo: string) => {
    try {
      await updateDoc(doc(db, 'work_assignments', assignmentId), { status: 'editing', sentBackAt: serverTimestamp() });
      // Work still in progress means the client may still need to say something about it.
      await reopenOrderChat(chatIdFor(assignmentId), undefined, 'The team is making changes — this chat is open again.');
      await sendNotification({
        userId: assignedTo,
        type: 'work_editing',
        title: 'Edits Required',
        message: 'Your work has been sent back for edits. Please review and resubmit.',
        link: '/tech/my-work',
      });
      setConfirmAction(null);
    } catch (error) {
      console.error('Failed to set editing:', error);
    }
  };

  const handleUndoEditing = async (assignmentId: string) => {
    try {
      await updateDoc(doc(db, 'work_assignments', assignmentId), { status: 'completed' });
      await lockOrderChat(chatIdFor(assignmentId));
    } catch (error) {
      console.error('Failed to undo editing:', error);
    }
  };

  /**
   * Opens the share sheet, creating the room first if this job predates client chats — otherwise
   * the link would be handed to a customer who lands on "this chat is no longer available".
   */
  const handleShareChat = async (a: WorkAssignment) => {
    if (currentUser) {
      await ensureOrderChat({
        assignment: a,
        memberName: member?.name,
        actorUid: currentUser.uid,
        actorName: currentUser.name,
        techAdminUid: currentUser.createdBy,
      });
    }
    setShareChatFor(a);
  };

  const handleDelete = async (assignmentId: string) => {
    try {
      const assignment = allAssignments.find(a => a.id === assignmentId);
      await deleteDoc(doc(db, 'work_assignments', assignmentId));
      /**
       * A room that belongs to the ORDER outlives the assignment: the order goes back to the queue
       * and the conversation holds the client's brief and whatever the seller collected before
       * anyone was assigned. Only a job with no sale behind it owns its room outright.
       */
      if (assignment?.chatId) {
        await detachAssignmentFromChat(
          assignment.chatId,
          'This job has gone back to the team queue and will be picked up by another member shortly.',
        );
      } else {
        await deleteOrderChat(assignmentId);
      }
      setConfirmAction(null);
    } catch (error) {
      console.error('Failed to delete assignment:', error);
    }
  };

  /** Takes the work back off this member and returns it to the Orders queue for someone else. */
  const handleUnassign = async (action: NonNullable<typeof confirmAction>) => {
    setUnassigning(true);
    try {
      const { returnedToQueue } = await unassignWork({
        assignmentId: action.id,
        assignedTo: action.assignedTo!,
        assignedToName: getMemberName(action.assignedTo!),
        orderId: action.orderId,
        title: action.title,
        actor: currentUser,
      });
      setConfirmAction(null);
      toast({
        title: 'Unassigned',
        description: returnedToQueue
          ? `"${action.title}" is back in Orders — assign it to another member from there.`
          : `"${action.title}" was removed from this member. It had no order behind it, so there was nothing to return to the queue.`,
      });
    } catch (error) {
      console.error('Failed to unassign:', error);
      toast({ title: 'Could not unassign', description: 'Please try again.', variant: 'destructive' });
    } finally {
      setUnassigning(false);
    }
  };

  const handleStartEdit = (a: WorkAssignment) => {
    setEditingId(a.id);
    const gender = (a.modelGender as ModelGender) || ModelGender.FEMALE;
    const attireType = (a.attireType as AttireType) || AttireType.TRADITIONAL;
    const isPresetLanguage = a.language && (ASSIGNMENT_LANGUAGE_OPTIONS as readonly string[]).includes(a.language);
    setEditForm({
      category: a.category, duration: a.duration, businessName: a.businessName || a.clientName || '', businessWhatsapp: a.businessWhatsapp || '',
      modelGender: gender, attireType, customAttire: a.customAttire || '',
      aspectRatio: a.aspectRatio || '9:16',
      language: a.language ? (isPresetLanguage ? a.language : 'Custom') : 'Telugu',
      customLanguage: a.language && !isPresetLanguage ? a.language : '',
      characterPack: a.characterPack || '',
      customCharacter: a.customCharacter || '',
      realLocationProvided: a.realLocationProvided === true,
      ...posterEditFieldsOf(a),
      ...briefEditFieldsOf(a),
    });
  };

  const handleSaveEdit = async () => {
    if (!editingId || !editForm) return;
    try {
      const clips = getClipCount(editForm.duration);
      const original = memberAssignments.find(x => x.id === editingId);
      // A poster keeps the value it was assigned at; one converted from an ad takes the Standard poster price.
      const price = isPosterCategory(editForm.category)
        ? (isPosterCategory(original?.category) && original?.pricePerUnit ? original.pricePerUnit : DEFAULT_POSTER_PRICE)
        : priceForClips(editForm.category, clips);
      const language = editForm.language === 'Custom' ? (editForm.customLanguage.trim() || 'Custom') : editForm.language;
      await updateDoc(doc(db, 'work_assignments', editingId), {
        category: editForm.category,
        pricePerUnit: price,
        totalPrice: price,
        businessName: editForm.businessName.trim(),
        ...(editForm.businessWhatsapp.trim() ? { businessWhatsapp: normalizePhone(editForm.businessWhatsapp.trim()) } : { businessWhatsapp: '' }),
        language,
        // Duration, clips, the ad spec — or the poster spec. See utils/assignmentEdit.
        ...categoryDependentPatch(editForm),
        // The brief, written whole — a cleared address is really cleared. See utils/assignmentEdit.
        ...briefPatch(editForm),
      });
      // Tell the member their brief moved. The AI Platform shows them exactly what changed if they
      // have it open; this is for when they do not, so a spec change is never silent.
      const edited = memberAssignments.find(a => a.id === editingId);
      if (edited?.assignedTo) {
        await sendNotification({
          userId: edited.assignedTo,
          type: 'work_editing',
          title: 'Ad specification updated',
          message: `The spec for "${editForm.businessName.trim() || 'your assigned ad'}" was changed. Open it to see what is different before you carry on.`,
          link: '/tech/my-work',
        });
      }
      setEditingId(null);
      setEditForm(null);
    } catch (error) {
      console.error('Failed to edit assignment:', error);
    }
  };

  const formatDuration = (seconds: number) => {
    if (seconds < 60) return `${seconds}s`;
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return s > 0 ? `${m}m ${s}s` : `${m}m`;
  };

  const getAssignedStamp = (assignment: WorkAssignment) => {
    const ts = assignment.assignedAt as any;
    const assignedDate = ts?.toDate?.()
      || (typeof ts?.seconds === 'number' ? new Date(ts.seconds * 1000) : undefined)
      || (assignment.assignedAtIso ? new Date(assignment.assignedAtIso) : undefined)
      || (assignment.date ? new Date(`${assignment.date}T00:00:00`) : undefined);
    if (!assignedDate || Number.isNaN(assignedDate.getTime())) return assignment.date || '—';
    return `${formatDate(assignedDate)} ${formatTime(assignedDate)}`;
  };

  const getAdName = (assignment: WorkAssignment) => assignment.businessName || assignment.clientName || assignment.displayTitle;

  const completedVisibleAssignments = useMemo(
    () => filteredAssignments.filter((a) => a.status === 'completed'),
    [filteredAssignments]
  );

  if (assignmentsLoading || usersLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Confirmation Dialog */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setConfirmAction(null)}>
          <div className="bg-card border border-border rounded-xl p-6 shadow-2xl max-w-md w-full mx-4" onClick={e => e.stopPropagation()}>
            <div className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-4 ${
              confirmAction.type === 'delete' ? 'bg-red-100 dark:bg-red-900/30'
                : confirmAction.type === 'unassign' ? 'bg-amber-100 dark:bg-amber-900/30'
                : 'bg-orange-100 dark:bg-orange-900/30'}`}>
              {confirmAction.type === 'delete'
                ? <Trash2 className="w-6 h-6 text-red-600 dark:text-red-400" />
                : confirmAction.type === 'unassign'
                ? <Undo2 className="w-6 h-6 text-amber-600 dark:text-amber-400" />
                : <Edit3 className="w-6 h-6 text-orange-600 dark:text-orange-400" />}
            </div>
            <h3 className="text-lg font-semibold text-center text-foreground mb-2">
              {confirmAction.type === 'delete' ? 'Delete Assignment'
                : confirmAction.type === 'unassign' ? 'Unassign & Return to Orders'
                : 'Send Back for Edits'}
            </h3>
            <p className="text-sm text-muted-foreground text-center mb-6">
              {confirmAction.type === 'delete'
                ? <>Are you sure you want to delete <strong className="text-foreground">{confirmAction.title}</strong>? This action cannot be undone.</>
                : confirmAction.type === 'unassign'
                ? <>Take <strong className="text-foreground">{confirmAction.title}</strong> off this member{confirmAction.orderId ? <> and put it back in <strong className="text-foreground">Orders</strong>, so it can be assigned to someone else</> : <>. This job has no order behind it, so there is nothing to return it to</>}. The member is told it was removed.</>
                : <>Send <strong className="text-foreground">{confirmAction.title}</strong> back to the member for edits?</>}
            </p>
            <div className="flex items-center space-x-3">
              <button onClick={() => setConfirmAction(null)}
                className="flex-1 px-4 py-2.5 text-sm font-medium rounded-lg border border-border text-foreground hover:bg-muted transition-colors">
                Cancel
              </button>
              <button
                disabled={unassigning}
                onClick={() => confirmAction.type === 'delete' ? handleDelete(confirmAction.id)
                  : confirmAction.type === 'unassign' ? handleUnassign(confirmAction)
                  : handleSetEditing(confirmAction.id, confirmAction.assignedTo!)}
                className={`flex-1 px-4 py-2.5 text-sm font-medium rounded-lg text-white transition-colors disabled:opacity-60 ${
                  confirmAction.type === 'delete' ? 'bg-red-600 hover:bg-red-700'
                    : confirmAction.type === 'unassign' ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-orange-600 hover:bg-orange-700'}`}>
                {confirmAction.type === 'delete' ? 'Delete'
                  : confirmAction.type === 'unassign' ? (unassigning ? 'Unassigning…' : 'Unassign')
                  : 'Send Back'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Verify Dialog — no pricing */}
      {verifyDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => !verifyingAll && setVerifyDialog(null)}>
          <div className="bg-card border border-border rounded-xl p-4 md:p-6 shadow-2xl w-full max-w-3xl mx-4 max-h-[85vh] overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-lg font-semibold text-foreground">
                  {verifyDialog.mode === 'all' ? `Verify All (${verifyDialog.items.length})` : 'Verify Assignment'}
                </h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Review ad name and date/time before confirming verification.
                </p>
              </div>
              <button onClick={() => setVerifyDialog(null)} disabled={verifyingAll}
                className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-50">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="border border-border rounded-lg overflow-hidden">
              <div className="grid grid-cols-7 gap-2 px-3 py-2 bg-muted/50 text-[11px] md:text-xs font-medium text-muted-foreground">
                <span className="col-span-4">Ad Name</span>
                <span className="col-span-3">Time & Date</span>
              </div>
              <div className="max-h-[45vh] overflow-y-auto divide-y divide-border">
                {verifyDialog.items.map(item => (
                  <div key={item.id} className="grid grid-cols-7 gap-2 px-3 py-2.5 text-xs md:text-sm text-foreground">
                    <span className="col-span-4 truncate" title={getAdName(item)}>{getAdName(item)}</span>
                    <span className="col-span-3 text-muted-foreground">{getAssignedStamp(item)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between mt-4">
              <p className="text-xs md:text-sm text-muted-foreground">
                Total items: <span className="font-semibold text-foreground">{verifyDialog.items.length}</span>
              </p>
              <div className="flex items-center gap-2">
                <button onClick={() => setVerifyDialog(null)} disabled={verifyingAll}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-border text-foreground hover:bg-muted transition-colors disabled:opacity-50">
                  Cancel
                </button>
                <button onClick={handleConfirmVerify} disabled={verifyingAll}
                  className="flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-green-600 text-white hover:bg-green-700 transition-colors disabled:opacity-50">
                  {verifyingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>{verifyingAll ? 'Verifying...' : 'Confirm Verify'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center gap-3">
        <button onClick={() => navigate('/team-leader/work-assign')}
          className="p-2 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold text-foreground">{member?.name || 'Member'}</h1>
          <p className="truncate text-xs text-muted-foreground">{member?.email}</p>
          {member && <JoinedLine member={member} profile={hrProfiles.get(member.uid)} className="mt-0.5" />}
        </div>
        <button onClick={() => navigate(`/team-leader/team/${memberId}`)} data-test="open-statistics"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-accent">
          <BarChart3 className="w-4 h-4" /> Statistics
        </button>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-border/70 bg-card/80 p-3 md:p-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 flex-wrap">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input type="text" placeholder="Search..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
              className="h-10 w-full rounded-xl border border-border/70 bg-background pl-9 pr-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/20" />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 rounded-xl border border-border/70 bg-background px-3 text-xs md:text-sm text-foreground outline-none flex-1 sm:flex-none">
              <option value="all">All Status</option>
              <option value="assigned">Assigned</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="verified">Verified</option>
              <option value="editing">Editing</option>
            </select>
            {!selectedRange?.from && (
              <select value={dayFilter} onChange={(e) => setDayFilter(e.target.value)}
                className="h-10 rounded-xl border border-border/70 bg-background px-3 text-xs md:text-sm text-foreground outline-none flex-1 sm:flex-none">
                {recentDays.map((d, i) => (
                  <option key={d.dateStr} value={String(i)}>{d.label} ({format(d.date, 'dd/MM')})</option>
                ))}
                <option value="all">All Days</option>
              </select>
            )}
            <DashboardDateRangePicker value={selectedRange} onSelect={(range) => { setSelectedRange(normalizeDateRange(range)); if (range?.from) setDayFilter('all'); }} />
            {(selectedRange?.from || dayFilter !== 'all') && (
              <button onClick={() => { setSelectedRange(undefined); setDayFilter('all'); }} className="h-10 rounded-xl border border-border/70 px-3 text-xs font-medium text-muted-foreground hover:bg-accent/60 hover:text-foreground">Clear</button>
            )}
            <button
              onClick={() => handleVerifyAll(completedVisibleAssignments)}
              disabled={verifyingAll || completedVisibleAssignments.length === 0}
              className="flex h-10 items-center gap-1.5 rounded-xl bg-green-100 px-3 text-xs md:text-sm font-medium text-green-700 hover:bg-green-200 dark:bg-green-900/30 dark:text-green-400 dark:hover:bg-green-900/50 disabled:cursor-not-allowed disabled:opacity-50">
              {verifyingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>{verifyingAll ? 'Verifying...' : `Verify All (${completedVisibleAssignments.length})`}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 md:gap-3">
        {['assigned', 'in_progress', 'completed', 'verified', 'editing'].map(status => {
          const count = filteredAssignments.filter(a => a.status === status).length;
          return (
            <div key={status} className="bg-card border rounded-lg p-2 md:p-3 text-center">
              <p className="text-xl md:text-2xl font-bold text-card-foreground">{count}</p>
              <p className="text-[10px] md:text-xs text-muted-foreground capitalize">{status.replace('_', ' ')}</p>
            </div>
          );
        })}
      </div>

      {/* View switch */}
      <div className="flex items-center justify-end">
        <ViewToggle mode={view} onChange={setView} />
      </div>

      {/* Assignment list / grid — no pricing */}
      <div className={view === 'grid' ? 'grid grid-cols-1 xl:grid-cols-2 gap-3 items-start' : 'space-y-3'}>
        {filteredAssignments.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground xl:col-span-2">
            <ClipboardList className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p className="text-lg font-medium">No assignments found</p>
          </div>
        ) : filteredAssignments.map(a => (
          <div key={a.id} className="bg-card border rounded-xl p-3 md:p-4 shadow-sm hover:shadow-md transition-shadow">
            {/* In grid mode a card is only half the viewport wide, so the action row must sit
                BELOW the details — side by side it squeezed the text into a vertical sliver.
                The `md:` breakpoint can't see that, hence keying off the view instead. */}
            <div className={`flex gap-3 ${view === 'grid' ? 'flex-col' : 'flex-col md:flex-row md:items-start md:justify-between'}`}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <h3 className="font-semibold text-card-foreground text-sm md:text-base">{a.businessName || a.displayTitle}</h3>
                  <span className={`text-[10px] md:text-xs font-medium px-2 py-0.5 rounded-full ${statusColors[a.status]}`}>
                    {a.status.replace('_', ' ')}
                  </span>
                  <span className="text-[10px] md:text-xs font-mono text-muted-foreground">{a.uniqueId}</span>
                </div>
                <SaleDeletedBanner assignment={a} />

                {/* Inline edit — full labeled grid (no price for leads) */}
                {editingId === a.id && editForm ? (
                  <div className="mt-3 rounded-xl border border-border bg-background/60 p-3 md:p-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {/* Category */}
                      <div>
                        <label className="block text-[11px] font-medium text-muted-foreground mb-1">Category</label>
                        <select value={editForm.category} onChange={(e) => {
                          const cat = e.target.value;
                          // A poster has no length; coming back from one opens on the first package.
                          setEditForm(prev => prev ? { ...prev, category: cat, ...categorySwitch(prev, cat) } : prev);
                        }} className="w-full border rounded-lg px-2.5 py-1.5 text-xs bg-background text-foreground border-border outline-none focus:ring-2 focus:ring-primary/20">
                          <option value="wishes">Wishes</option>
                          <option value="promotional">Promotional</option>
                          <option value="cinematic">Cinematic</option>
                          <option value="poster">🖼️ Poster</option>
                        </select>
                      </div>

                      {/* Duration — a poster has no length */}
                      {!isPosterCategory(editForm.category) && (<div>
                        <label className="block text-[11px] font-medium text-muted-foreground mb-1">Duration</label>
                        <DurationPicker
                          category={editForm.category}
                          duration={editForm.duration}
                          onChange={(duration) => setEditForm(prev => prev ? { ...prev, duration } : prev)}
                        />
                      </div>)}

                      {/* Business Name */}
                      <div>
                        <label className="block text-[11px] font-medium text-muted-foreground mb-1">Business Name</label>
                        <input type="text" placeholder="e.g. Sharma Electronics" value={editForm.businessName}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, businessName: e.target.value } : prev)}
                          className="w-full border rounded-lg px-2.5 py-1.5 text-xs bg-background text-foreground border-border placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-primary/20" />
                      </div>

                      {/* Business WhatsApp */}
                      <div>
                        <label className="block text-[11px] font-medium text-muted-foreground mb-1">Business WhatsApp</label>
                        <input type="text" placeholder="e.g. 9876543210" value={editForm.businessWhatsapp}
                          onChange={(e) => setEditForm(prev => prev ? { ...prev, businessWhatsapp: e.target.value } : prev)}
                          className="w-full border rounded-lg px-2.5 py-1.5 text-xs bg-background text-foreground border-border placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-primary/20" />
                      </div>

                      {!isPosterCategory(editForm.category) && (
                        <SpecialCategoryFields
                          characterPack={editForm.characterPack}
                          realLocationProvided={editForm.realLocationProvided}
                          customCharacter={editForm.customCharacter}
                          onChange={(patch) => setEditForm(prev => prev ? { ...prev, ...patch } : prev)}
                        />
                      )}

                      {/* Model and attire — attire stays for a human-model special category ("Normal Ad
                          (Female)" and the rest), and both drop out for deities and cartoons. */}
                      {!isPosterCategory(editForm.category) && (
                        <ModelAttireFields
                          size="sm"
                          characterPack={editForm.characterPack}
                          modelGender={editForm.modelGender}
                          attireType={editForm.attireType}
                          customAttire={editForm.customAttire}
                          onChange={(patch) => setEditForm(prev => prev ? { ...prev, ...patch } : prev)}
                        />
                      )}

                      {isPosterCategory(editForm.category) && (
                        <PosterSpecFields
                          size="sm"
                          className="sm:col-span-2 lg:col-span-3"
                          posterSize={editForm.posterSize}
                          posterStyle={editForm.posterStyle}
                          occasion={editForm.festival}
                          posterCount={editForm.posterCount}
                          showCount
                          onChange={({ occasion, ...rest }) => setEditForm(prev => prev
                            ? { ...prev, ...rest, ...(occasion !== undefined ? { festival: occasion } : {}) }
                            : prev)}
                        />
                      )}

                      {/* Aspect Ratio — video only */}
                      {!isPosterCategory(editForm.category) && (<div>
                        <label className="block text-[11px] font-medium text-muted-foreground mb-1">Aspect Ratio</label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(['9:16', '16:9'] as const).map(r => (
                            <button key={r} type="button" onClick={() => setEditForm(prev => prev ? { ...prev, aspectRatio: r } : prev)}
                              className={`px-2 py-1.5 rounded-lg text-xs font-mono font-medium border transition-colors ${
                                editForm.aspectRatio === r ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-accent'
                              }`}>
                              {r}
                            </button>
                          ))}
                        </div>
                      </div>)}

                      {/* Language */}
                      <div>
                        <label className="block text-[11px] font-medium text-muted-foreground mb-1">Language</label>
                        <select value={editForm.language} onChange={(e) => setEditForm(prev => prev ? { ...prev, language: e.target.value } : prev)}
                          className="w-full border rounded-lg px-2.5 py-1.5 text-xs bg-background text-foreground border-border outline-none focus:ring-2 focus:ring-primary/20">
                          {ASSIGNMENT_LANGUAGE_OPTIONS.map(l => <option key={l} value={l}>{l}</option>)}
                        </select>
                        {editForm.language === 'Custom' && (
                          <input type="text" placeholder="Type the language…" value={editForm.customLanguage}
                            onChange={(e) => setEditForm(prev => prev ? { ...prev, customLanguage: e.target.value } : prev)}
                            className="w-full mt-1.5 border rounded-lg px-2.5 py-1.5 text-xs bg-background text-foreground border-border placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-primary/20" />
                        )}
                      </div>
                    </div>

                    {/* The occasion and the client's brief — Work Assign asked for them; an edit could not change them. */}
                    <AssignmentBriefFields className="mt-3"
                      category={editForm.category} festival={editForm.festival}
                      businessInfo={editForm.businessInfo} businessAddress={editForm.businessAddress} requirementNotes={editForm.requirementNotes}
                      onChange={(patch) => setEditForm(prev => prev ? { ...prev, ...patch } : prev)} />

                    <div className="mt-3 pt-3 border-t border-border flex items-center justify-end gap-2">
                      <button onClick={() => { setEditingId(null); setEditForm(null); }}
                        className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-muted text-muted-foreground rounded-lg transition-colors hover:text-foreground">
                        <X className="w-3 h-3" /><span>Cancel</span>
                      </button>
                      <button onClick={handleSaveEdit}
                        className="flex items-center gap-1 px-4 py-1.5 text-xs font-semibold bg-green-600 text-white rounded-lg transition-colors hover:bg-green-700">
                        <Save className="w-3 h-3" /><span>Save Changes</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-x-3 md:gap-x-4 gap-y-1 text-xs md:text-sm text-muted-foreground">
                      <span>Assigned: <strong className="text-foreground">{getAssignedStamp(a)}</strong></span>
                      {(a.businessName || a.clientName) && <span>Business: <strong className="text-foreground">{a.businessName || a.clientName}</strong></span>}
                      <span>Category: <strong className="capitalize text-foreground">{a.category}</strong></span>
                      <span>{isPosterCategory(a.category) || isServiceJob(a) ? assignmentSizeLabel(a) : `${a.clipCount} clips + EC · ${a.duration}`}</span>
                      {a.totalDurationSeconds > 0 && <span>Time: {formatDuration(a.totalDurationSeconds)}</span>}
                      <span className="font-mono text-[10px] md:text-xs">Code: {a.accessCode}</span>
                    </div>
                    <PosterSpecChips a={a} className="mt-1.5" />
                    {(a.modelGender || a.attireType || a.aspectRatio || a.language || a.characterPack) && (
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {/* A pack ad has no human model, so this chip replaces the model/attire
                            pair rather than describing someone who never appears. */}
                        {getCharacterPack(a.characterPack) ? (
                          <>
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
                              🎭 {getCharacterPack(a.characterPack)!.label}
                            </span>
                            {/* A human-model entry still has clothes worth reading off the card. */}
                            {getCharacterPack(a.characterPack)?.family === 'human' && a.attireType && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400">
                                {attireLabel(a.attireType, a.customAttire, a.characterPack)}
                              </span>
                            )}
                          </>
                        ) : (
                        <>
                        {a.modelGender && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">
                            {a.modelGender === 'male' ? '👨 Male' : '👩 Female'}
                          </span>
                        )}
                        {a.attireType && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400">
                            {attireLabel(a.attireType, a.customAttire, a.characterPack)}
                          </span>
                        )}
                        </>
                        )}
                        {/* On every ad, not only a pack one. A real-premises job cannot be STARTED until
                            the client's photographs land, so this belongs on the card beside the ratio
                            rather than hidden behind a treatment most ads do not have. */}
                        {a.realLocationProvided !== undefined && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
                            {a.realLocationProvided ? "📷 Client's photos" : '🏙️ AI background'}
                          </span>
                        )}
                        {a.aspectRatio && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full font-mono bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">{a.aspectRatio}</span>
                        )}
                        {a.language && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">{a.language}</span>
                        )}
                      </div>
                    )}
                    {a.businessWhatsapp && (
                      <div className="flex items-center gap-2 mt-2">
                        <a href={getWhatsAppUrl(a.businessWhatsapp)} target="_blank" rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-green-100 text-green-700 hover:bg-green-200 dark:bg-green-900/30 dark:text-green-400 dark:hover:bg-green-900/50 transition-colors text-xs font-medium">
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>{formatPhoneDisplay(a.businessWhatsapp)}</span>
                        </a>
                        <button
                          onClick={() => { navigator.clipboard.writeText(a.businessWhatsapp!); setCopiedPhone(a.id); setTimeout(() => setCopiedPhone(null), 2000); }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-accent text-xs transition-colors"
                          title="Copy number">
                          {copiedPhone === a.id ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedPhone === a.id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
              <div className={`flex flex-wrap items-center gap-1.5 md:gap-2 ${view === 'grid' ? 'w-full' : ''}`}>
                {/* Re-share the requirements for this exact assignment, any time. */}
                <button onClick={() => setShareAssignment(a)}
                  className="flex items-center space-x-1 px-2 md:px-3 py-1 md:py-1.5 text-[10px] md:text-xs font-medium bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:hover:bg-emerald-900/50 rounded-lg transition-colors">
                  <MessageCircle className="w-3 h-3 md:w-3.5 md:h-3.5" /><span>Share requirements</span>
                </button>
                {/* The client's chat: hand over the link, or read what has been said in it. */}
                <button onClick={() => handleShareChat(a)}
                  className="relative flex items-center space-x-1 px-2 md:px-3 py-1 md:py-1.5 text-[10px] md:text-xs font-medium bg-sky-100 text-sky-700 hover:bg-sky-200 dark:bg-sky-900/30 dark:text-sky-400 dark:hover:bg-sky-900/50 rounded-lg transition-colors">
                  <MessagesSquare className="w-3 h-3 md:w-3.5 md:h-3.5" /><span>Chat with client</span>
                  {chatState[a.id]?.unread > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
                      {chatState[a.id].unread}
                    </span>
                  )}
                </button>
                {a.status === 'completed' && (
                  <button onClick={() => handleVerify(a)}
                    className="flex items-center space-x-1 px-2 md:px-3 py-1 md:py-1.5 text-[10px] md:text-xs font-medium bg-green-100 text-green-700 hover:bg-green-200 dark:bg-green-900/30 dark:text-green-400 dark:hover:bg-green-900/50 rounded-lg transition-colors">
                    <CheckCircle2 className="w-3 h-3 md:w-3.5 md:h-3.5" /><span>Verify</span>
                  </button>
                )}
                {(a.status === 'completed' || a.status === 'verified') && (
                  <button onClick={() => setConfirmAction({ type: 'sendback', id: a.id, assignedTo: a.assignedTo, title: a.businessName || a.displayTitle })}
                    className="flex items-center space-x-1 px-2 md:px-3 py-1 md:py-1.5 text-[10px] md:text-xs font-medium bg-orange-100 text-orange-700 hover:bg-orange-200 dark:bg-orange-900/30 dark:text-orange-400 dark:hover:bg-orange-900/50 rounded-lg transition-colors">
                    <Edit3 className="w-3 h-3 md:w-3.5 md:h-3.5" /><span>Send Back</span>
                  </button>
                )}
                {a.status === 'editing' && (
                  <button onClick={() => handleUndoEditing(a.id)}
                    className="flex items-center space-x-1 px-2 md:px-3 py-1 md:py-1.5 text-[10px] md:text-xs font-medium bg-purple-100 text-purple-700 hover:bg-purple-200 dark:bg-purple-900/30 dark:text-purple-400 dark:hover:bg-purple-900/50 rounded-lg transition-colors">
                    <Undo2 className="w-3 h-3 md:w-3.5 md:h-3.5" /><span>Undo</span>
                  </button>
                )}
                {a.status !== 'verified' && editingId !== a.id && !isServiceJob(a) && (
                  <button onClick={() => handleStartEdit(a)}
                    className="flex items-center space-x-1 px-2 md:px-3 py-1 md:py-1.5 text-[10px] md:text-xs font-medium bg-blue-100 text-blue-700 hover:bg-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:hover:bg-blue-900/50 rounded-lg transition-colors">
                    <Pencil className="w-3 h-3 md:w-3.5 md:h-3.5" /><span>Edit</span>
                  </button>
                )}
                {a.status !== 'verified' && currentUser && (
                  <ReassignWork assignment={a} currentUser={{ uid: currentUser.uid, name: currentUser.name }}
                    members={allUsers.filter(u => u.role === 'tech_member' && u.createdBy === currentUser.createdBy && u.isActive !== false && !u.externalCreator)} />
                )}
                {/* Work still in flight can be pulled back to the queue; finished work cannot,
                    because unassigning it would throw away what the member delivered. */}
                {(a.status === 'assigned' || a.status === 'in_progress' || a.status === 'editing') && (
                  <button onClick={() => setConfirmAction({ type: 'unassign', id: a.id, assignedTo: a.assignedTo, title: a.businessName || a.displayTitle, orderId: a.orderId })}
                    className="flex items-center space-x-1 px-2 md:px-3 py-1 md:py-1.5 text-[10px] md:text-xs font-medium bg-amber-100 text-amber-700 hover:bg-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:hover:bg-amber-900/50 rounded-lg transition-colors">
                    <Undo2 className="w-3 h-3 md:w-3.5 md:h-3.5" /><span>Unassign</span>
                  </button>
                )}
                <button onClick={() => setConfirmAction({ type: 'delete', id: a.id, title: a.businessName || a.displayTitle })}
                  className="flex items-center space-x-1 px-2 md:px-3 py-1 md:py-1.5 text-[10px] md:text-xs font-medium bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-400 dark:hover:bg-red-900/50 rounded-lg transition-colors">
                  <Trash2 className="w-3 h-3 md:w-3.5 md:h-3.5" /><span>Delete</span>
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {memberId && <AgreementListForMember memberId={memberId} />}

      {shareAssignment && (
        <RequirementsShareModal
          memberName={member?.name || 'this member'}
          phone={member?.phone}
          message={buildAssignmentRequirementsMessage({ ...shareAssignment, ...shareBrief })}
          loading={shareBrief.loading}
          onClose={() => setShareAssignment(null)}
        />
      )}

      {shareChatFor && (
        <ShareChatModal
          chatId={orderChatIdOf(shareChatFor)}
          businessName={shareChatFor.businessName || shareChatFor.clientName}
          uniqueId={shareChatFor.uniqueId}
          category={shareChatFor.category}
          festival={shareChatFor.festival}
          clientPhone={shareChatFor.businessWhatsapp}
          onOpenChat={() => setOpenChatFor(shareChatFor)}
          onClose={() => setShareChatFor(null)}
        />
      )}

      {openChatFor && (
        <StaffOrderChat
          assignment={openChatFor}
          memberName={member?.name}
          canShare
          onClose={() => setOpenChatFor(null)}
        />
      )}
    </div>
  );
}
