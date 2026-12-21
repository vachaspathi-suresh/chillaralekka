import React, { useState } from 'react';
import { Group } from '../types';
import { Share2, Copy, Check, MessageSquare, X } from 'lucide-react';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface InviteModalProps {
  isOpen: boolean;
  onClose: () => void;
  group: Group;
}

export const InviteModal: React.FC<InviteModalProps> = ({ isOpen, onClose, group }) => {
  const [copied, setCopied] = useState(false);
  useEscapeKey(isOpen, onClose);

  if (!isOpen) return null;

  const currentUrl = window.location.origin;
  const inviteLink = `${currentUrl}/?invite=${group.invite_code}`;

  const handleCopy = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(inviteLink);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = inviteLink;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (e) {
      console.warn('Failed to copy to clipboard:', e);
      window.prompt('Copy your invite link:', inviteLink);
    }
  };

  const whatsappMessage = `Oi Flatmates! 👋\nJoin our flat *"${group.name}"* on ChillaraLekka to add and split our daily expenses!\n👉 Join here: ${inviteLink}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Invite Flatmates"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl glass-panel border border-white/10 p-6 space-y-5 shadow-2xl relative"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-amber-500/20 text-amber-400">
              <Share2 className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-white">Invite Flatmates</h3>
              <p className="text-[10px] text-amber-400">{group.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invite modal"
            className="p-1 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Code display */}
        <div className="text-center p-4 rounded-2xl bg-slate-900 border border-amber-500/30 space-y-1">
          <div className="text-[10px] uppercase font-bold tracking-wider text-slate-400">
            Flat Invite Code
          </div>
          <div className="text-2xl font-black font-mono tracking-widest text-amber-300">
            {group.invite_code}
          </div>
        </div>

        {/* Actions */}
        <div className="space-y-2.5">
          <button
            onClick={handleCopy}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-white/10 flex items-center justify-center gap-2 transition-all active:scale-95"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-amber-400" />}
            <span>{copied ? 'Invite Link Copied!' : 'Copy Invite Link'}</span>
          </button>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 transition-all active:scale-95"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Share on WhatsApp Group</span>
          </a>
        </div>

        <p className="text-[10px] text-slate-500 text-center leading-relaxed">
          Anyone with this link will automatically join "{group.name}" after logging in.
        </p>
      </div>
    </div>
  );
};
