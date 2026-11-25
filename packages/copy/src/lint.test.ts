import { describe, expect, it } from 'vitest';
import {
  APPOINTMENT_ONLY_DISCLOSURE,
  NON_ATTORNEY_DISCLAIMER,
  ULTIMATE_DETAILING_DISCLOSURE,
} from './disclosures';
import { lintCustomerCopy } from './lint';

describe('disclosure snapshots', () => {
  it('matches the non-attorney disclaimer byte for byte', () => {
    expect(NON_ATTORNEY_DISCLAIMER).toBe(
      'I am not an attorney licensed to practice law in this Commonwealth. I am not allowed to draft legal records, give advice on legal matters, including immigration, or charge a fee for those activities.',
    );
  });

  it('matches the appointment-only disclosure byte for byte', () => {
    expect(APPOINTMENT_ONLY_DISCLOSURE).toBe(
      'Central PA Notary LLC is a mobile, in-person, and remote online appointment-only notary service. Our registered business address is not a public walk-in location. All appointments are subject to confirmation.',
    );
  });

  it('matches the Ultimate Detailing sentence byte for byte', () => {
    expect(ULTIMATE_DETAILING_DISCLOSURE).toBe(
      'This is not a public walk-in notary office or PennDOT Agent Service location.',
    );
  });
});

describe('customer copy lint', () => {
  it('rejects confirmation language', () => {
    expect(
      lintCustomerCopy('Your appointment is confirmed.').some((v) => v.rule === 'confirmation'),
    ).toBe(true);
    expect(lintCustomerCopy('You are booked.').length).toBeGreaterThan(0);
    expect(lintCustomerCopy('This time is reserved.').length).toBeGreaterThan(0);
    expect(lintCustomerCopy('Service is guaranteed.').length).toBeGreaterThan(0);
    expect(lintCustomerCopy('You are scheduled for Tuesday.').length).toBeGreaterThan(0);
  });

  it('allows the spec phrases', () => {
    expect(lintCustomerCopy('All appointments require confirmation.')).toEqual([]);
    expect(lintCustomerCopy('All appointments are subject to confirmation.')).toEqual([]);
    expect(lintCustomerCopy('Requested times are not confirmed availability.')).toEqual([]);
    expect(lintCustomerCopy('This is not a confirmed appointment.')).toEqual([]);
    expect(lintCustomerCopy(APPOINTMENT_ONLY_DISCLOSURE)).toEqual([]);
  });

  it('rejects PennDOT agent claims outside the allowed sentence', () => {
    expect(
      lintCustomerCopy('We offer title transfer and license plate services.').some(
        (v) => v.rule === 'penndot',
      ),
    ).toBe(true);
    expect(lintCustomerCopy('Come in for registration processing.').length).toBeGreaterThan(0);
    expect(lintCustomerCopy('We are a PennDOT agent.').length).toBeGreaterThan(0);
    expect(lintCustomerCopy(ULTIMATE_DETAILING_DISCLOSURE)).toEqual([]);
  });
});
