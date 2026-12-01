import { Field } from '@central-pa-notary/ui';
import { actQuantity, NOTARIAL_ACTS, signerNumbers, toggleAct, toggleSigner } from './choices';
import type { Draft } from './draft';

export function ActPicker({
  draft,
  update,
}: {
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
}) {
  return (
    <section className="act-panel" aria-labelledby="notarial-acts-heading">
      <h2 id="notarial-acts-heading">Notarial acts</h2>
      <p className="act-intro">Select an act, then set the quantity.</p>
      <Field
        label="How many people need to sign?"
        type="number"
        min={1}
        value={draft.signers}
        onChange={(event) => {
          const signers = Number(event.target.value);
          const act_signers = { ...draft.act_signers };
          for (const act of NOTARIAL_ACTS) {
            act_signers[act.id] = (act_signers[act.id] ?? []).filter(
              (signer) => signer >= 1 && signer <= Math.floor(signers),
            );
          }
          update({ signers, act_signers });
        }}
      />
      <div className="act-list" role="group" aria-label="Notarial acts">
        {NOTARIAL_ACTS.map((act) => {
          const selected = draft.acts.includes(act.id);
          const quantity = draft.act_quantities[act.id];
          const chosen = draft.act_signers[act.id] ?? [];
          const counted = actQuantity(quantity) ?? 1;
          return (
            <article className="act-card" data-selected={selected} key={act.id}>
              <button
                className="act-toggle"
                type="button"
                aria-pressed={selected}
                onClick={() => update(toggleAct(draft, act.id))}
              >
                <span className="act-check" aria-hidden="true">
                  {selected ? '✓' : ''}
                </span>
                <span>{act.label}</span>
              </button>
              {selected ? (
                <div className="act-details">
                  <div className="qty-stepper">
                    <span>Quantity</span>
                    <button
                      type="button"
                      aria-label={`Decrease ${act.label} quantity`}
                      disabled={counted <= 1}
                      onClick={() =>
                        update({
                          act_quantities: {
                            ...draft.act_quantities,
                            [act.id]: Math.max(1, counted - 1),
                          },
                        })
                      }
                    >
                      −
                    </button>
                    <input
                      aria-label={`${act.label} quantity`}
                      type="number"
                      min={1}
                      inputMode="numeric"
                      value={quantity}
                      onChange={(event) =>
                        update({
                          act_quantities: {
                            ...draft.act_quantities,
                            [act.id]: Number(event.target.value),
                          },
                        })
                      }
                    />
                    <button
                      type="button"
                      aria-label={`Increase ${act.label} quantity`}
                      onClick={() =>
                        update({
                          act_quantities: {
                            ...draft.act_quantities,
                            [act.id]: counted + 1,
                          },
                        })
                      }
                    >
                      +
                    </button>
                  </div>
                  {Math.floor(draft.signers) > 1 ? (
                    <div className="signer-list" role="group" aria-label={`${act.label} signers`}>
                      <span className="signer-caption">Applies to</span>
                      {signerNumbers(draft.signers).map((signer) => (
                        <button
                          key={signer}
                          className="signer-chip"
                          type="button"
                          aria-pressed={chosen.includes(signer)}
                          onClick={() =>
                            update({
                              act_signers: {
                                ...draft.act_signers,
                                [act.id]: toggleSigner(chosen, signer),
                              },
                            })
                          }
                        >
                          Signer {signer}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
