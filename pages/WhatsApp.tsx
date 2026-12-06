import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Info,
  Loader2,
  MessageSquare,
  Mic,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  Settings,
  Smile,
  Square,
  X,
} from 'lucide-react';
import type { WhatsAppContact, WhatsAppMessage } from '../types';
import LeadIntelligencePanel from '../components/LeadIntelligencePanel';
import { useWhatsAppContacts, useWhatsAppMessages, useWhatsAppTemplates } from '../src/hooks/useQueries';
import { useLeadIntelligence } from '../src/hooks/useQueries';
import {
  useMarkWhatsAppConversationRead,
  useSendWhatsAppMediaMessage,
  useSendWhatsAppMessage,
  useSendWhatsAppTemplate,
  useMarkLeadSuggestionSent,
} from '../src/hooks/useMutations';
import { useToastNotifications } from '../src/contexts/ToastContext';
import { useCapabilities } from '../src/hooks/useCapabilities';
import { getBusinessTerminology } from '../src/utils/businessMode';
import { formatDate } from '../utils';
import { createWhatsAppVoiceRecorder } from '../src/utils/whatsappVoiceRecorder';

type ContactFilter = 'all' | 'unread';
type WhatsAppTemplate = { id: string; name: string; language: string; status: string; category: string; components?: any[] };
type QueuedAttachment = { id: string; file: File; dataUrl: string; voice?: boolean };
const CONTACT_PAGE_SIZE = 50;
const ATTACHMENT_MIME_TYPES = new Set([
  'image/jpeg', 'image/png', 'video/mp4', 'video/3gpp',
  'audio/aac', 'audio/amr', 'audio/mpeg', 'audio/mp4', 'audio/ogg',
  'application/pdf', 'text/plain', 'text/csv', 'application/msword',
  'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

function attachmentMimeType(file: File): string {
  if (file.type) return file.type.toLowerCase();
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  const byExtension: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', '3gp': 'video/3gpp',
    aac: 'audio/aac', amr: 'audio/amr', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg',
    pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', doc: 'application/msword',
    xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };
  return byExtension[extension] || 'application/octet-stream';
}

const EMOJIS = ['😀', '😂', '😍', '🙏', '👍', '❤️', '🎉', '✅', '📦', '🚚', '💳', '☎️'];

function formatTime(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString('en-BD', { hour: 'numeric', minute: '2-digit' });
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return formatDate(date);
}

function messageDateLabel(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'TODAY';
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'YESTERDAY';
  return formatDate(date).toUpperCase();
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'WA';
}

function friendlySavedMessageName(name: string): string {
  const value = name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return value ? value.replace(/\b\w/g, (letter) => letter.toUpperCase()) : 'Saved message';
}

function friendlyError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : '';
  return message && !/api|webhook|credential|token|configured|curl|http|meta|business account|graph/i.test(message) ? message : fallback;
}

const ContactAvatar: React.FC<{ contact: Pick<WhatsAppContact, 'name'>; small?: boolean }> = ({ contact, small }) => (
  <div className={`${small ? 'h-9 w-9 text-xs' : 'h-11 w-11 text-sm'} flex shrink-0 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-700`}>
    {initials(contact.name)}
  </div>
);

const MessageStatus: React.FC<{ message: WhatsAppMessage }> = ({ message }) => {
  if (message.direction !== 'outbound') return null;
  if (message.status === 'failed') return <AlertCircle size={13} className="text-red-500" aria-label="Failed" />;
  if (message.status === 'read') return <CheckCheck size={14} className="text-sky-500" aria-label="Read" />;
  if (message.status === 'delivered') return <CheckCheck size={14} className="text-gray-400" aria-label="Delivered" />;
  return <Check size={14} className="text-gray-400" aria-label={message.status || 'Sent'} />;
};

const MessageContent: React.FC<{ message: WhatsAppMessage }> = ({ message }) => {
  const type = message.type;
  if ((type === 'image' || type === 'sticker') && message.mediaUrl) {
    return (
      <>
        <a href={message.mediaUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg bg-gray-100">
          <img src={message.mediaUrl} alt={message.caption || 'WhatsApp image'} className="max-h-80 w-full object-contain" />
        </a>
        {(message.caption || message.text) && <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{message.caption || message.text}</p>}
      </>
    );
  }
  if (type === 'video' && message.mediaUrl) {
    return (
      <>
        <video src={message.mediaUrl} controls className="max-h-80 w-full rounded-lg bg-black" />
        {(message.caption || message.text) && <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{message.caption || message.text}</p>}
      </>
    );
  }
  if (type === 'audio' && message.mediaUrl) return <audio src={message.mediaUrl} controls className="max-w-full" />;
  if (type === 'document') {
    return (
      <a href={message.mediaUrl || '#'} target={message.mediaUrl ? '_blank' : undefined} rel="noreferrer" className="flex min-w-0 items-center gap-3 rounded-lg bg-black/5 p-3">
        <FileText size={24} className="shrink-0 text-blue-600" />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{message.fileName || 'Document'}</p>
          {message.caption && <p className="mt-0.5 truncate text-xs opacity-70">{message.caption}</p>}
        </div>
      </a>
    );
  }
  if (type === 'template') return <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">Saved message</p>;
  return <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{message.text || message.caption || (type === 'unsupported' || type === 'unknown' ? 'This WhatsApp message type is not supported in the inbox yet.' : `[${type}]`)}</p>;
};

const MessageBubble: React.FC<{ message: WhatsAppMessage }> = ({ message }) => {
  const outgoing = message.direction === 'outbound';
  return (
    <div className={`flex ${outgoing ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[86%] rounded-2xl px-3 py-2 shadow-sm sm:max-w-[72%] lg:max-w-[65%] ${outgoing ? 'rounded-br-sm bg-[#d9fdd3] text-gray-900' : 'rounded-bl-sm border border-gray-100 bg-white text-gray-900'}`}>
        <MessageContent message={message} />
        <div className="mt-1 flex items-center justify-end gap-1">
          <span className="text-[10px] text-gray-500">{formatTime(message.messageAt)}</span>
          <MessageStatus message={message} />
        </div>
        {message.errorMessage && <p className="mt-1 max-w-sm text-[11px] font-medium text-red-600">{message.errorMessage}</p>}
      </div>
    </div>
  );
};

function templateVariableFields(template: WhatsAppTemplate | undefined): Array<{ key: string; label: string; componentIndex: number; componentType: string; placeholder: string }> {
  const fields: Array<{ key: string; label: string; componentIndex: number; componentType: string; placeholder: string }> = [];
  (template?.components || []).forEach((component, componentIndex) => {
    const componentType = String(component?.type || '').toLowerCase();
    const text = String(component?.text || '');
    const placeholders = Array.from(new Set(Array.from(text.matchAll(/\{\{(\d+)\}\}/g), (match) => match[1]))).sort((a, b) => Number(a) - Number(b));
    placeholders.forEach((placeholder) => fields.push({ key: `${componentIndex}:${placeholder}`, label: `Message detail ${fields.length + 1}`, componentIndex, componentType, placeholder }));
  });
  return fields;
}

const TemplateModal: React.FC<{
  open: boolean;
  templates: WhatsAppTemplate[];
  loading: boolean;
  error?: string;
  pending: boolean;
  onClose: () => void;
  onSend: (template: WhatsAppTemplate, values: Record<string, string>) => void;
}> = ({ open, templates, loading, error, pending, onClose, onSend }) => {
  const [selection, setSelection] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const selected = templates.find((template) => `${template.name}:${template.language}` === selection);
  const fields = useMemo(() => templateVariableFields(selected), [selected]);
  useEffect(() => { if (!open) { setSelection(''); setValues({}); } }, [open]);
  if (!open) return null;
  const hasMediaHeader = (selected?.components || []).some((component) => String(component?.type || '').toLowerCase() === 'header' && String(component?.format || 'text').toLowerCase() !== 'text');
  const missingValue = fields.some((field) => !values[field.key]?.trim());
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-gray-950/40 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between"><h3 className="text-lg font-black text-gray-900">Send a saved message</h3><button onClick={onClose} className="rounded-full p-2 text-gray-400 hover:bg-gray-100"><X size={18} /></button></div>
        <p className="mt-2 text-sm text-gray-500">Choose a ready-made message and fill in the requested details.</p>
        {loading ? <div className="flex justify-center py-10"><Loader2 className="animate-spin text-emerald-600" /></div> : error ? (
          <div className="mt-5 rounded-xl border border-red-100 bg-red-50 p-4 text-sm font-medium text-red-700">Saved messages could not be loaded. Please try again or ask an administrator for help.</div>
        ) : (
          <>
            <label className="mt-5 block space-y-2 text-sm font-bold text-gray-700">
              <span>Saved message</span>
              <div className="relative">
                <select value={selection} onChange={(event) => { setSelection(event.target.value); setValues({}); }} className="w-full appearance-none rounded-xl border border-gray-200 bg-white px-4 py-3 pr-10 outline-none focus:border-emerald-500">
                  <option value="">Choose a saved message</option>
                  {templates.map((template) => <option key={`${template.id}:${template.language}`} value={`${template.name}:${template.language}`}>{friendlySavedMessageName(template.name)}</option>)}
                </select>
                <ChevronDown size={17} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
              </div>
            </label>
            {fields.map((field) => (
              <label key={field.key} className="mt-4 block space-y-2 text-sm font-bold text-gray-700">
                <span>{field.label}</span>
                <input value={values[field.key] || ''} onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))} className="w-full rounded-xl border border-gray-200 px-4 py-3 outline-none focus:border-emerald-500" />
              </label>
            ))}
            {hasMediaHeader && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-800">This saved message needs a photo or video that cannot be added here. Please choose another one.</p>}
            {!loading && templates.length === 0 && <p className="mt-5 rounded-xl bg-gray-50 p-4 text-sm text-gray-500">No saved messages are available yet.</p>}
            <button type="button" disabled={!selected || missingValue || hasMediaHeader || pending} onClick={() => selected && onSend(selected, values)} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
              {pending && <Loader2 size={17} className="animate-spin" />} Send saved message
            </button>
          </>
        )}
      </div>
    </div>
  );
};

const WhatsApp: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToastNotifications();
  const { settings: capabilitySettings } = useCapabilities();
  const terminology = getBusinessTerminology(capabilitySettings?.businessMode);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(() => searchParams.get('contactId'));
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filter, setFilter] = useState<ContactFilter>('all');
  const [contactPage, setContactPage] = useState(1);
  const [text, setText] = useState('');
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false);
  const [showEmojiMenu, setShowEmojiMenu] = useState(false);
  const [selectedAttachments, setSelectedAttachments] = useState<QueuedAttachment[]>([]);
  const [recording, setRecording] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showLeadPanel, setShowLeadPanel] = useState(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const documentInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const shouldStickToBottom = useRef(true);
  const previousContactId = useRef<string | null>(null);

  useEffect(() => { const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250); return () => window.clearTimeout(timer); }, [search]);
  useEffect(() => { const contactId = searchParams.get('contactId'); if (contactId) setSelectedContactId(contactId); }, [searchParams]);
  useEffect(() => { if (selectedContactId && searchParams.get('contactId') !== selectedContactId) setSearchParams({ contactId: selectedContactId }, { replace: true }); }, [selectedContactId, searchParams, setSearchParams]);
  useEffect(() => { setContactPage(1); }, [debouncedSearch, filter]);

  const contactsQuery = useWhatsAppContacts({ search: debouncedSearch, filter, page: contactPage, pageSize: CONTACT_PAGE_SIZE }, true);
  const contacts = contactsQuery.data?.data || [];
  const configured = contactsQuery.data?.configured ?? true;
  const messagesQuery = useWhatsAppMessages(selectedContactId, Boolean(selectedContactId));
  const selectedContact = contacts.find((contact) => contact.id === selectedContactId) || messagesQuery.data?.contact || null;
  const contactCount = contactsQuery.data?.count || 0;
  const contactPageCount = Math.max(1, Math.ceil(contactCount / CONTACT_PAGE_SIZE));
  const leadIntelligence = useLeadIntelligence({ channel: 'whatsapp', contactId: selectedContactId || undefined }, showLeadPanel && Boolean(selectedContactId));
  const messages = messagesQuery.data?.data || [];
  const templatesQuery = useWhatsAppTemplates(showTemplates);
  const markRead = useMarkWhatsAppConversationRead();
  const sendText = useSendWhatsAppMessage();
  const sendMedia = useSendWhatsAppMediaMessage();
  const sendTemplate = useSendWhatsAppTemplate();
  const markSuggestionSent = useMarkLeadSuggestionSent();
  const sending = sendText.isPending || sendMedia.isPending || sendTemplate.isPending;

  useEffect(() => () => { recorderStreamRef.current?.getTracks().forEach((track) => track.stop()); }, []);

  useEffect(() => {
    const container = messagesRef.current;
    if (!container) return;
    const contactChanged = previousContactId.current !== selectedContactId;
    if (contactChanged) {
      setSelectedAttachments([]);
      if (recorderRef.current?.state === 'recording') {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
        recorderStreamRef.current?.getTracks().forEach((track) => track.stop());
        recorderStreamRef.current = null;
        setRecording(false);
      }
    }
    if (contactChanged || shouldStickToBottom.current) container.scrollTop = container.scrollHeight;
    previousContactId.current = selectedContactId;
  }, [selectedContactId, messages.length, messages[messages.length - 1]?.status]);

  useEffect(() => {
    if (selectedContact && selectedContact.unreadCount > 0 && !markRead.isPending) markRead.mutate(selectedContact.id);
  }, [selectedContact?.id, selectedContact?.unreadCount]);

  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = 'auto';
    textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
  }, [text]);

  const submitText = async () => {
    const body = text.trim();
    if (!selectedContactId || sending) return;
    if (selectedAttachments.length === 0) {
      if (!body) return;
      try {
        await sendText.mutateAsync({ contactId: selectedContactId, text: body });
        setText(''); shouldStickToBottom.current = true;
      } catch (error) {
        toast.error(friendlyError(error, 'Could not send the message. Please try again.'));
      }
      return;
    }

    let remainingText = body;
    for (const attachment of selectedAttachments) {
      const mimeType = attachmentMimeType(attachment.file);
      const supportsCaption = mimeType.startsWith('image/') || mimeType.startsWith('video/') || !mimeType.startsWith('audio/');
      const caption = remainingText && supportsCaption ? remainingText : '';
      try {
        await sendMedia.mutateAsync({ contactId: selectedContactId, dataUrl: attachment.dataUrl, fileName: attachment.file.name, mimeType, caption, voice: Boolean(attachment.voice) });
        setSelectedAttachments((current) => current.filter((item) => item.id !== attachment.id));
        if (caption) { remainingText = ''; setText(''); }
        shouldStickToBottom.current = true;
      } catch (error) {
        toast.error(friendlyError(error, 'Could not send the attachment. Please try again.'));
        return;
      }
    }
    if (remainingText) {
      try {
        await sendText.mutateAsync({ contactId: selectedContactId, text: remainingText });
        setText(''); shouldStickToBottom.current = true;
      } catch (error) {
        toast.error(friendlyError(error, 'Could not send the message. Please try again.'));
      }
    }
  };
  const sendSuggestedReply = async (suggestion: { id: string; text: string }) => {
    if (!selectedContactId) return;
    await sendText.mutateAsync({ contactId: selectedContactId, text: suggestion.text });
    await markSuggestionSent.mutateAsync({ suggestionId: suggestion.id });
  };

  const fileToDataUrl = (file: File) => new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || '')); reader.onerror = () => reject(new Error('Could not read the selected file.')); reader.readAsDataURL(file); });

  const selectFiles = async (files: File[], voice = false) => {
    setShowAttachmentMenu(false);
    if (!selectedContactId || files.length === 0) return;
    if (selectedAttachments.length + files.length > 10) { toast.error('You can queue up to 10 attachments at a time.'); return; }
    try {
      const queued: QueuedAttachment[] = [];
      for (const file of files) {
        const mimeType = attachmentMimeType(file);
        if (!ATTACHMENT_MIME_TYPES.has(mimeType)) { toast.error(`“${file.name}” is not a supported WhatsApp file type.`); continue; }
        const maxBytes = mimeType.startsWith('image/') ? 5 * 1024 * 1024 : 16 * 1024 * 1024;
        if (file.size > maxBytes) { toast.error(mimeType.startsWith('image/') ? `“${file.name}” is over the 5 MB image limit.` : `“${file.name}” is over the 16 MB attachment limit.`); continue; }
        queued.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, dataUrl: await fileToDataUrl(file), voice });
        voice = false;
      }
      if (queued.length) setSelectedAttachments((current) => [...current, ...queued]);
    } catch (error) {
      toast.error(friendlyError(error, 'Could not prepare the attachment. Please choose it again.'));
    }
  };

  const toggleRecording = async () => {
    if (recording) { recorderRef.current?.stop(); setRecording(false); return; }
    if (!selectedContactId || sending) return;
    if (selectedAttachments.length >= 10) { toast.error('Remove an attachment before recording a voice message.'); return; }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { toast.error('Voice recording is not supported in this browser.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recorderStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = createWhatsAppVoiceRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size > 0) audioChunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        const blob = new Blob(audioChunksRef.current, { type: 'audio/ogg' });
        stream.getTracks().forEach((track) => track.stop());
        recorderStreamRef.current = null;
        audioChunksRef.current = [];
        if (!blob.size) { toast.error('The voice recording was empty. Please record it again.'); return; }
        const file = new File([blob], `voice-${Date.now()}.ogg`, { type: 'audio/ogg' });
        try { await selectFiles([file], true); }
        catch { toast.error('Could not prepare the voice recording for review.'); }
      };
      recorder.start();
      setRecording(true);
    } catch {
      recorderStreamRef.current?.getTracks().forEach((track) => track.stop());
      recorderStreamRef.current = null;
      toast.error('Microphone access was not available.');
    }
  };

  const submitTemplate = async (template: WhatsAppTemplate, values: Record<string, string>) => {
    if (!selectedContactId) return;
    const fields = templateVariableFields(template);
    const grouped = new Map<number, { type: string; parameters: Array<{ type: 'text'; text: string }> }>();
    fields.forEach((field) => {
      const group = grouped.get(field.componentIndex) || { type: field.componentType, parameters: [] };
      group.parameters.push({ type: 'text', text: values[field.key].trim() }); grouped.set(field.componentIndex, group);
    });
    try {
      await sendTemplate.mutateAsync({ contactId: selectedContactId, templateName: template.name, languageCode: template.language, components: Array.from(grouped.values()) });
      setShowTemplates(false); shouldStickToBottom.current = true;
    } catch (error) { toast.error(friendlyError(error, 'Could not send the saved message. Please try again.')); }
  };

  const listPanel = (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="shrink-0 bg-emerald-700 px-4 pb-3 pt-4 text-white">
        <div className="mb-3 flex items-center justify-between">
          <div><h1 className="text-lg font-black">WhatsApp</h1><p className="text-[11px] font-medium text-emerald-100">{terminology.customers} conversations</p></div>
          <div className="flex items-center gap-1">
            <button onClick={() => contactsQuery.refetch()} className="rounded-full p-2 hover:bg-emerald-600" aria-label="Refresh chats"><RefreshCw size={18} className={contactsQuery.isFetching ? 'animate-spin' : ''} /></button>
          </div>
        </div>
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-emerald-200" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search chats or numbers" className="w-full rounded-lg bg-emerald-600/70 py-2 pl-10 pr-4 text-sm text-white outline-none placeholder:text-emerald-200 focus:bg-emerald-600" />
        </div>
      </div>
      <div className="flex shrink-0 gap-2 border-b border-gray-100 px-4 py-2">
        {(['all', 'unread'] as ContactFilter[]).map((value) => <button key={value} onClick={() => setFilter(value)} className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${filter === value ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>{value}</button>)}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {contactsQuery.isPending ? Array.from({ length: 6 }).map((_, index) => <div key={index} className="flex animate-pulse gap-3 px-4 py-3"><div className="h-11 w-11 rounded-full bg-gray-100" /><div className="flex-1"><div className="mt-1 h-3 w-1/2 rounded bg-gray-100" /><div className="mt-3 h-3 w-4/5 rounded bg-gray-100" /></div></div>) : contactsQuery.isError ? (
          <div className="p-6 text-center"><AlertCircle className="mx-auto text-red-400" /><p className="mt-3 text-sm font-bold text-gray-700">Could not load chats</p><p className="mt-1 text-xs text-red-600">Please try again. If it still does not work, ask an administrator for help.</p></div>
        ) : contacts.length === 0 ? (
          <div className="flex h-full min-h-56 flex-col items-center justify-center px-8 text-center"><MessageSquare size={36} className="text-gray-200" /><p className="mt-4 text-sm font-bold text-gray-700">No conversations yet</p><p className="mt-1 text-xs leading-relaxed text-gray-400">New messages will appear here.</p></div>
        ) : <>{contacts.map((contact) => (
          <button key={contact.id} onClick={() => { setSelectedContactId(contact.id); shouldStickToBottom.current = true; }} className={`flex w-full items-center gap-3 border-b border-gray-50 px-4 py-3 text-left hover:bg-gray-50 ${selectedContactId === contact.id ? 'bg-emerald-50' : ''}`}>
            <ContactAvatar contact={contact} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2"><h3 className="truncate text-sm font-bold text-gray-900">{contact.name}</h3><span className={`shrink-0 text-[10px] ${contact.unreadCount ? 'font-bold text-emerald-600' : 'text-gray-400'}`}>{formatTime(contact.lastMessageAt)}</span></div>
              <div className="mt-1 flex items-center justify-between gap-2"><p className="truncate text-xs text-gray-500">{contact.lastMessageType === 'template' ? 'Saved message' : (contact.lastMessagePreview || contact.phoneNumber)}</p>{contact.unreadCount > 0 && <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">{contact.unreadCount > 99 ? '99+' : contact.unreadCount}</span>}</div>
            </div>
          </button>
        ))}{contactPageCount > 1 && <div className="sticky bottom-0 flex items-center justify-between border-t border-gray-100 bg-white/95 px-3 py-2 text-xs font-bold text-gray-600 backdrop-blur"><button type="button" disabled={contactPage <= 1 || contactsQuery.isFetching} onClick={() => setContactPage((page) => Math.max(1, page - 1))} className="rounded-lg border border-gray-200 px-3 py-1.5 disabled:opacity-40">Previous</button><span>{contactPage} / {contactPageCount}</span><button type="button" disabled={contactPage >= contactPageCount || contactsQuery.isFetching} onClick={() => setContactPage((page) => Math.min(contactPageCount, page + 1))} className="rounded-lg border border-gray-200 px-3 py-1.5 disabled:opacity-40">Next</button></div>}</>}
      </div>
    </div>
  );

  const chatPanel = selectedContactId ? (
    <div className="flex h-full min-h-0 flex-col bg-[#efeae2]">
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-3 shadow-sm">
        <button onClick={() => setSelectedContactId(null)} className="rounded-full p-2 text-emerald-700 hover:bg-gray-100 md:hidden"><ArrowLeft size={20} /></button>
        {selectedContact ? <ContactAvatar contact={selectedContact} small /> : <div className="h-9 w-9 animate-pulse rounded-full bg-gray-100" />}
        <div className="min-w-0 flex-1"><h2 className="truncate text-sm font-black text-gray-900">{selectedContact?.name || messagesQuery.data?.contact.name || 'WhatsApp contact'}</h2><p className="truncate text-[11px] text-gray-500">+{selectedContact?.phoneNumber || messagesQuery.data?.contact.phoneNumber || ''}</p></div>
        <button onClick={() => setShowLeadPanel((value) => !value)} className={`rounded-lg border px-3 py-2 text-xs font-bold ${showLeadPanel ? 'border-violet-200 bg-violet-50 text-violet-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}><Info size={15} className="mr-1 inline" /> Lead AI</button><button onClick={() => setShowTemplates(true)} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold text-gray-600 hover:bg-gray-50">Saved message</button>
      </div>

      <div ref={messagesRef} onScroll={(event) => { const element = event.currentTarget; shouldStickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 120; }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5">
        {messagesQuery.isPending ? <div className="flex h-full items-center justify-center"><Loader2 className="animate-spin text-emerald-600" /></div> : messagesQuery.isError ? <div className="mx-auto mt-8 max-w-md rounded-xl bg-white p-5 text-center shadow-sm"><AlertCircle className="mx-auto text-red-400" /><p className="mt-2 text-sm font-bold text-red-700">Messages could not be loaded. Please try again.</p></div> : messages.length === 0 ? (
          <div className="flex h-full items-center justify-center"><div className="max-w-sm rounded-xl bg-white/90 p-5 text-center shadow-sm"><p className="text-sm font-bold text-gray-800">No messages in this conversation</p><p className="mt-1 text-xs leading-relaxed text-gray-500">Send a message to start the conversation.</p></div></div>
        ) : (
          <div className="space-y-2">
            {messages.map((message, index) => {
              const label = messageDateLabel(message.messageAt);
              const previousLabel = index > 0 ? messageDateLabel(messages[index - 1].messageAt) : '';
              return <React.Fragment key={message.id}>{label !== previousLabel && <div className="flex justify-center py-2"><span className="rounded-lg bg-white/90 px-3 py-1 text-[10px] font-bold text-gray-500 shadow-sm">{label}</span></div>}<MessageBubble message={message} /></React.Fragment>;
            })}
          </div>
        )}
      </div>

      <div className="relative shrink-0 border-t border-gray-200 bg-white px-3 py-2">
        <input ref={imageInputRef} type="file" multiple accept="image/jpeg,image/png,video/mp4,video/3gpp,audio/aac,audio/amr,audio/mpeg,audio/mp4,audio/ogg" className="hidden" onChange={(event) => { const files = Array.from(event.currentTarget.files || []); event.currentTarget.value = ''; void selectFiles(files); }} />
        <input ref={documentInputRef} type="file" multiple accept="application/pdf,text/plain,text/csv,application/msword,application/vnd.ms-excel,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation" className="hidden" onChange={(event) => { const files = Array.from(event.currentTarget.files || []); event.currentTarget.value = ''; void selectFiles(files); }} />
        {showAttachmentMenu && <div className="absolute bottom-16 left-3 z-20 w-48 rounded-xl border border-gray-100 bg-white p-1.5 shadow-xl"><button onClick={() => imageInputRef.current?.click()} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"><ImageIcon size={17} className="text-purple-500" />Photo, video or audio</button><button onClick={() => documentInputRef.current?.click()} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"><FileText size={17} className="text-blue-500" />Document</button></div>}
        {showEmojiMenu && <div className="absolute bottom-16 left-12 z-20 grid w-64 grid-cols-6 gap-1 rounded-xl border border-gray-100 bg-white p-3 shadow-xl">{EMOJIS.map((emoji) => <button key={emoji} onClick={() => { setText((current) => current + emoji); setShowEmojiMenu(false); textareaRef.current?.focus(); }} className="rounded p-1 text-xl hover:bg-gray-100">{emoji}</button>)}</div>}
        {selectedAttachments.length > 0 && <div className="mb-2 flex gap-2 overflow-x-auto pb-1">{selectedAttachments.map((attachment) => <div key={attachment.id} className="relative flex w-32 shrink-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-gray-50 p-2">{attachment.voice || attachment.file.type.startsWith('audio/') ? <audio src={attachment.dataUrl} controls className="w-full" aria-label="Review voice message" /> : attachment.file.type.startsWith('image/') ? <img src={attachment.dataUrl} alt={attachment.file.name} className="h-20 w-full rounded-lg object-cover" /> : attachment.file.type.startsWith('video/') ? <video src={attachment.dataUrl} controls className="h-20 w-full rounded-lg object-cover" /> : <div className="flex h-20 items-center justify-center"><FileText size={28} className="text-blue-600" /></div>}<p className="mt-1 truncate pr-5 text-[11px] font-semibold text-gray-700">{attachment.voice ? 'Voice message' : attachment.file.name}</p><button type="button" onClick={() => setSelectedAttachments((current) => current.filter((item) => item.id !== attachment.id))} className="absolute right-1 top-1 rounded-full bg-white/95 p-1 text-gray-600 shadow hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${attachment.voice ? 'voice message' : attachment.file.name}`}><X size={14} /></button></div>)}</div>}
        <div className="flex items-end gap-2">
          <button disabled={sending} onClick={() => { setShowAttachmentMenu((value) => !value); setShowEmojiMenu(false); }} className="rounded-full p-2.5 text-gray-500 hover:bg-gray-100 disabled:opacity-50"><Paperclip size={19} /></button>
          <button disabled={sending} onClick={() => { setShowEmojiMenu((value) => !value); setShowAttachmentMenu(false); }} className="rounded-full p-2.5 text-gray-500 hover:bg-gray-100 disabled:opacity-50"><Smile size={19} /></button>
          <div className="flex min-h-10 min-w-0 flex-1 items-end rounded-2xl bg-gray-50 px-3 py-2 ring-1 ring-gray-100 focus-within:ring-emerald-300">
            <textarea ref={textareaRef} rows={1} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); submitText(); } }} disabled={sending} placeholder={selectedAttachments.length ? 'Add a caption or message' : 'Type a message'} className="max-h-[120px] min-h-5 w-full resize-none bg-transparent text-sm leading-5 outline-none disabled:opacity-50" />
          </div>
          <button type="button" onClick={toggleRecording} disabled={sending} aria-label={recording ? 'Stop recording voice message' : 'Record voice message'} title={recording ? 'Stop recording' : 'Record voice message'} className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${recording ? 'bg-red-600 text-white animate-pulse' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'} disabled:opacity-50`}>{recording ? <Square size={17} fill="currentColor" /> : <Mic size={19} />}</button>
          <button type="button" onClick={submitText} disabled={(!text.trim() && selectedAttachments.length === 0) || sending || recording} aria-label="Send message" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">{sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}</button>
        </div>
      </div>
    </div>
  ) : (
    <div className="hidden h-full flex-col items-center justify-center bg-gray-50 px-8 text-center md:flex">
      {!configured ? <><div className="flex h-28 w-28 items-center justify-center rounded-full bg-amber-50"><Settings size={42} className="text-amber-400" /></div><h2 className="mt-6 text-xl font-black text-gray-800">Set up WhatsApp</h2><p className="mt-2 max-w-md text-sm leading-relaxed text-gray-500">WhatsApp is not ready yet. Open settings to finish the setup.</p><Link to="/settings?tab=whatsapp" className="mt-5 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700">Open settings</Link></> : <><div className="flex h-32 w-32 items-center justify-center rounded-full bg-emerald-50"><MessageSquare size={52} className="text-emerald-300" /></div><h2 className="mt-6 text-xl font-black text-gray-800">WhatsApp conversations</h2><p className="mt-2 max-w-md text-sm leading-relaxed text-gray-500">Choose a conversation to view messages.</p></>}
    </div>
  );

  return (
    <div className="relative flex h-full min-h-0 w-full overflow-hidden bg-white">
      <div className={`${selectedContactId ? 'hidden md:flex' : 'flex'} h-full min-h-0 w-full shrink-0 flex-col border-r border-gray-100 md:w-[360px] md:min-w-[360px]`}>{listPanel}</div>
      {selectedContactId && showLeadPanel && <LeadIntelligencePanel lead={leadIntelligence.data} loading={leadIntelligence.isPending || leadIntelligence.isFetching} error={leadIntelligence.error instanceof Error ? leadIntelligence.error.message : null} onClose={() => setShowLeadPanel(false)} onRefresh={() => leadIntelligence.refetch()} onSendSuggestion={sendSuggestedReply} />}
      <div className={`${selectedContactId ? 'flex' : 'hidden md:flex'} h-full min-h-0 min-w-0 flex-1 flex-col`}>{chatPanel}</div>
      <TemplateModal open={showTemplates} templates={(templatesQuery.data?.data || []) as WhatsAppTemplate[]} loading={templatesQuery.isPending} error={templatesQuery.error?.message} pending={sendTemplate.isPending} onClose={() => setShowTemplates(false)} onSend={submitTemplate} />
    </div>
  );
};

export default WhatsApp;
