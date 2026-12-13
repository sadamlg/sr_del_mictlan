import { MessageCircle } from 'lucide-react';

export const WHATSAPP_URL = 'https://wa.me/5217299271093';

export default function WhatsAppLink({ className = '', children }) {
  return (
    <a
      href={WHATSAPP_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Contactar por WhatsApp; se abre en una pestaña nueva"
      title="WhatsApp"
      className={className}
    >
      <MessageCircle className="size-6 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      {children}
    </a>
  );
}
