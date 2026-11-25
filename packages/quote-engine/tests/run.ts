import { failCount, passCount } from './helpers.ts';
import { runAcceptance } from './acceptance.test.ts';
import { runExamples } from './examples.test.ts';

try {
  console.log('acceptance');
  runAcceptance();
  console.log('examples');
  runExamples();
} catch (error) {
  console.error(error);
  process.exit(1);
}

console.log(`\n${passCount()} passed, ${failCount()} failed`);
process.exit(failCount() === 0 ? 0 : 1);
