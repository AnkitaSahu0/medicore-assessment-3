## Summary
Describe the clinical workflow, defect fix, or infrastructure change.

## Related Issue / Assessment
- Issue / Ticket ID:
- MediCore Assessment(s):

## Clinical Data & Access Control Checklist (Mandatory)
- [ ] Changes to RBAC, IDOR checks, or consent scopes reviewed by security owner
- [ ] Database migrations are backward-compatible and tested with rollback/restore
- [ ] No real patient PHI, secrets, or credentials included (synthetic data only)
- [ ] Automated tests added/updated for success, invalid input, authorization, and failure paths
- [ ] OpenAPI / README documentation updated if API contracts changed
