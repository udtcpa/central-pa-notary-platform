import { useRef, useState, type PointerEvent } from 'react';
import { Button, Field } from '@central-pa-notary/ui';

export interface SignatureValue {
  signer_name: string;
  signature_type: 'typed' | 'drawn';
  drawn_png_base64?: string;
  checkbox_confirmed: true;
  agreement_version_id: string;
  agreement_text_hash: string;
}

export function AgreementBlock({
  bodyText,
  versionLabel,
  checked,
  onChecked,
}: {
  bodyText: string;
  versionLabel: string;
  checked: boolean;
  onChecked: (value: boolean) => void;
}) {
  return (
    <section aria-label="Fee agreement">
      <h3>Fee agreement {versionLabel}</h3>
      <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit' }}>{bodyText}</pre>
      <label style={{ display: 'flex', gap: '0.5rem', minHeight: 44, alignItems: 'center' }}>
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChecked(event.target.checked)}
        />
        I have reviewed this agreement.
      </label>
    </section>
  );
}

export function SignaturePad({
  agreementVersionId,
  agreementTextHash,
  onChange,
}: {
  agreementVersionId: string;
  agreementTextHash: string;
  onChange: (value: SignatureValue | null) => void;
}) {
  const [mode, setMode] = useState<'typed' | 'drawn'>('typed');
  const [name, setName] = useState('');
  const [checked, setChecked] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokes = useRef<ImageData[]>([]);

  function emit(nextName: string, nextMode: 'typed' | 'drawn', nextChecked: boolean) {
    if (!nextChecked || nextName.trim().length < 2) {
      onChange(null);
      return;
    }
    if (nextMode === 'drawn') {
      const canvas = canvasRef.current;
      const base64 = canvas ? (canvas.toDataURL('image/png').split(',')[1] ?? '') : '';
      onChange({
        signer_name: nextName.trim(),
        signature_type: 'drawn',
        drawn_png_base64: base64,
        checkbox_confirmed: true,
        agreement_version_id: agreementVersionId,
        agreement_text_hash: agreementTextHash,
      });
      return;
    }
    onChange({
      signer_name: nextName.trim(),
      signature_type: 'typed',
      checkbox_confirmed: true,
      agreement_version_id: agreementVersionId,
      agreement_text_hash: agreementTextHash,
    });
  }

  function pointer(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (event.type === 'pointerdown') {
      strokes.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      ctx.beginPath();
      ctx.moveTo(x, y);
    } else if (event.buttons === 1) {
      ctx.lineTo(x, y);
      ctx.stroke();
    }
  }

  return (
    <div>
      <label style={{ display: 'flex', gap: '0.5rem', minHeight: 44, alignItems: 'center' }}>
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => {
            setChecked(event.target.checked);
            emit(name, mode, event.target.checked);
          }}
        />
        I accept this estimate and agreement.
      </label>
      <Field
        label="Full legal name"
        value={name}
        autoComplete="name"
        onChange={(event) => {
          setName(event.target.value);
          emit(event.target.value, mode, checked);
        }}
      />
      <Button type="button" variant="secondary" onClick={() => setMode('typed')}>
        Type signature
      </Button>
      <Button type="button" variant="secondary" onClick={() => setMode('drawn')}>
        Draw signature
      </Button>
      {mode === 'typed' ? (
        <p style={{ fontFamily: 'Georgia, serif', fontSize: '1.8rem' }}>{name}</p>
      ) : (
        <div>
          <canvas
            ref={canvasRef}
            width={480}
            height={160}
            aria-label="Draw your signature"
            style={{ touchAction: 'none', border: '1px solid #d5d0c8', width: '100%' }}
            onPointerDown={pointer}
            onPointerMove={pointer}
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              const canvas = canvasRef.current;
              const ctx = canvas?.getContext('2d');
              const previous = strokes.current.pop();
              if (canvas && ctx && previous) ctx.putImageData(previous, 0, 0);
              else ctx?.clearRect(0, 0, canvas?.width ?? 0, canvas?.height ?? 0);
            }}
          >
            Undo
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              const canvas = canvasRef.current;
              canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
              strokes.current = [];
            }}
          >
            Clear
          </Button>
        </div>
      )}
    </div>
  );
}
