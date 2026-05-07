import { interviewService } from '../services/interview.service';

interface CLIOptions {
  tenantId: string;
  dryRun: boolean;
  requesterId: string;
}

function parseArgs(argv: string[]): CLIOptions {
  const opts: CLIOptions = {
    tenantId: process.env.TENANT_ID || '',
    dryRun: false,
    requesterId: process.env.REQUESTER_ID || 'system',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--tenant' || arg === '--tenantId') {
      opts.tenantId = argv[i + 1] || '';
      i += 1;
      continue;
    }
    if (arg.startsWith('--tenant=')) {
      opts.tenantId = arg.split('=')[1] || '';
      continue;
    }
    if (arg === '--requesterId' || arg === '--requester-id') {
      opts.requesterId = argv[i + 1] || opts.requesterId;
      i += 1;
      continue;
    }
    if (arg.startsWith('--requesterId=')) {
      opts.requesterId = arg.split('=')[1] || opts.requesterId;
      continue;
    }
    if (arg === '--dryRun' || arg === '--dry-run') {
      opts.dryRun = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      console.log('Usage: npm run interviews:backfill -- --tenant=<tenantId> [--requesterId=<userId>] [--dryRun]');
      process.exit(0);
    }
  }

  if (!opts.tenantId) {
    console.error('Missing required option: --tenant=<tenantId>');
    process.exit(1);
  }

  return opts;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  console.log(`Starting interview backfill (${options.dryRun ? 'dry run' : 'write'}) for tenant ${options.tenantId}`);

  const result = await interviewService.backfillLegacyInterviews(
    options.tenantId,
    options.requesterId,
    options.dryRun,
  );

  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error('Interview backfill failed:', error);
  process.exit(1);
});
