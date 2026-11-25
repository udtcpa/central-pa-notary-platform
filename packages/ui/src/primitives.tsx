import {
  createContext,
  useContext,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' };

export function Button({ variant = 'primary', className = '', ...props }: ButtonProps) {
  const tone = variant === 'secondary' ? 'secondary' : '';
  return <button className={`cpn-btn ${tone} ${className}`.trim()} {...props} />;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`cpn-card ${className}`.trim()}>{children}</section>;
}

type FieldProps = {
  label: string;
  hint?: string;
} & (
  | ({ multiline?: false } & InputHTMLAttributes<HTMLInputElement>)
  | ({ multiline: true } & TextareaHTMLAttributes<HTMLTextAreaElement>)
);

export function Field({ label, hint, multiline, id, ...props }: FieldProps) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <label className="cpn-field" htmlFor={fieldId}>
      <span>{label}</span>
      {multiline ? (
        <textarea id={fieldId} {...(props as TextareaHTMLAttributes<HTMLTextAreaElement>)} />
      ) : (
        <input id={fieldId} {...(props as InputHTMLAttributes<HTMLInputElement>)} />
      )}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

export function Select({
  label,
  children,
  id,
  ...props
}: { label: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <label className="cpn-field" htmlFor={fieldId}>
      <span>{label}</span>
      <select id={fieldId} {...props}>
        {children}
      </select>
    </label>
  );
}

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="cpn-stepper">
      {steps.map((step, index) => (
        <li key={step} aria-current={index === current ? 'step' : undefined}>
          {index + 1}. {step}
        </li>
      ))}
    </ol>
  );
}

export function Dialog({
  title,
  open,
  onClose,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      role="presentation"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(20,32,51,0.45)',
        display: 'grid',
        placeItems: 'center',
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={title} className="cpn-dialog">
        <h2>{title}</h2>
        {children}
        <Button variant="secondary" type="button" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

const ToastContext = createContext<(message: string) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <ToastContext.Provider value={setMessage}>
      {children}
      {message ? (
        <div className="cpn-toast" role="status">
          {message}
        </div>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

export function Table({ columns, rows }: { columns: string[]; rows: ReactNode[][] }) {
  return (
    <table className="cpn-table">
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {row.map((cell, cellIndex) => (
              <td key={cellIndex}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Badge({ children }: { children: ReactNode }) {
  return <span className="cpn-badge">{children}</span>;
}

export function Tabs({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="cpn-tabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === value}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function Skeleton({ label = 'Loading' }: { label?: string }) {
  return <div className="cpn-skeleton" role="status" aria-label={label} />;
}

export function EmptyState({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="cpn-empty">
      <strong>{title}</strong>
      {detail ? <p>{detail}</p> : null}
    </div>
  );
}
