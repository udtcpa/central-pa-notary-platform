import { DISCLOSURES, type DisclosureVariant } from '@central-pa-notary/copy';

export function DisclaimerBlock({
  variant,
  serverText,
}: {
  variant: DisclosureVariant;
  serverText?: string | null;
}) {
  const text = DISCLOSURES[variant];
  if (serverText && serverText !== text) {
    console.warn(`Disclosure mismatch for ${variant}. Rendering the verbatim constant.`);
  }
  return (
    <p className="cpn-disclaimer" data-disclaimer={variant}>
      {text}
    </p>
  );
}
