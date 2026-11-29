// Dependency security check (CI): fails on any high or critical advisory in what the API, admin
// console and mobile app ship, except the accepted ones below. Each accepted entry says why and
// when to look again; once the review date passes, the check fails until someone re-decides.
// Usage: npm run audit:deps
import { execFileSync } from 'node:child_process';

const ACCEPTED = {
  // Prisma CLI (migrations only) pulls in `effect`, whose ReDoS is in schema template literals
  // Prisma builds from its own config, never from user input. Fixed only by downgrading Prisma.
  effect: { reason: 'Prisma CLI at migration time only; no user input', review: '2027-03-01' },
  '@prisma/config': { reason: 'as effect', review: '2027-03-01' },
  prisma: { reason: 'as effect', review: '2027-03-01' },
  // Expo's build fingerprinting (minimatch ReDoS) runs on developer machines and EAS builders.
  '@expo/fingerprint': { reason: 'Build tool, not in the app bundle', review: '2027-03-01' },
  minimatch: { reason: 'via @expo/fingerprint', review: '2027-03-01' },
  expo: { reason: 'via @expo/fingerprint', review: '2027-03-01' },
};
let out;
try {
  out = execFileSync('npm', ['audit', '--omit=dev', '--json'], { encoding: 'utf8' });
} catch (e) {
  out = e.stdout; // npm audit exits 1 when it finds anything
}
const { vulnerabilities = {} } = JSON.parse(out);
const today = new Date().toISOString().slice(0, 10);
const problems = [];
for (const [name, v] of Object.entries(vulnerabilities)) {
  if (!['high', 'critical'].includes(v.severity)) continue;
  const ok = ACCEPTED[name];
  if (!ok) problems.push(`${name} (${v.severity}): not reviewed`);
  else if (ok.review < today) problems.push(`${name}: accepted until ${ok.review}, review again`);
}
const counts = Object.values(vulnerabilities).reduce((n, v) => ({ ...n, [v.severity]: (n[v.severity] || 0) + 1 }), {});
console.log('npm audit (shipped dependencies):', JSON.stringify(counts));
if (problems.length) {
  console.error(problems.map((p) => `✗ ${p}`).join('\n'));
  process.exit(1);
}
console.log('✓ No unreviewed high or critical advisories.');
