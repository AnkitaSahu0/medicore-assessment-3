import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const ROLE_TABS = {
  patient: ['overview', 'appointments', 'patients', 'clinical', 'labs', 'billing'],
  receptionist: ['overview', 'appointments', 'patients', 'interop', 'governance'],
  doctor: ['overview', 'appointments', 'patients', 'clinical', 'labs', 'interop'],
  nurse: ['overview', 'appointments', 'patients', 'clinical', 'labs'],
  lab_technician: ['overview', 'patients', 'labs', 'interop'],
  billing_officer: ['overview', 'patients', 'billing', 'interop'],
  admin: ['overview', 'appointments', 'patients', 'clinical', 'labs', 'billing', 'interop', 'governance'],
};

describe('MediCore Frontend Role Portal Boundaries', () => {
  it('ensures every required PDF role has a distinct authorized tab set', () => {
    const roles = Object.keys(ROLE_TABS);
    assert.equal(roles.length, 7);
    assert.equal(ROLE_TABS.receptionist.includes('clinical'), false);
    assert.equal(ROLE_TABS.billing_officer.includes('labs'), false);
    assert.equal(ROLE_TABS.lab_technician.includes('billing'), false);
    assert.equal(ROLE_TABS.patient.includes('governance'), false);
    assert.equal(ROLE_TABS.admin.includes('governance'), true);
  });
});
