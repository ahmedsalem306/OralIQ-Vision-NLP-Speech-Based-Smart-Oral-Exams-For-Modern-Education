# Khokha monthly add-on — staged rollout

New oral exams default to `khokha_enabled=false`. They retain camera checks,
answer recording, transcription, grading, and the normal sitting/attempt limits.
They do not start the Khokha dialogue microphone or play character clips.

Existing exam rows are migrated with `khokha_enabled=true` so shared links
continue to behave as before. Later questions inherit the first question's
mode; the client cannot change an existing group's mode by sending a field.

Creating a **new** Khokha exam requires a paid base plan and a separate
`users.khokha_expires_at` entitlement in the future. The dialogue endpoints
reject ordinary exams. New Khokha exams also check the entitlement when a
student starts a sitting; an already admitted sitting may finish on its
original deadline. Pre-add-on links are marked as legacy and keep their
original behavior. The billing status response reports the entitlement and
an indicative monthly add-on price of 20% of the base plan's monthly EGP price
(Basic: 40 EGP, Professional: 120 EGP). Checkout is disabled. No client route
can grant the entitlement.

Before collecting payment: measure actual variable cost per Khokha sitting,
define a bounded monthly allowance and overage policy, verify Kashier sandbox
purchase/renewal/cancellation/refund flows, and add an audited server-side
activation path. Do not advertise the indicative price as an unlimited-use
promise. The existing-link migration is a compatibility grant, not a new paid
purchase.
