type MigrationInquiryDocument = { relFile: string; data: unknown };
export function inquiryStatuses(documents: MigrationInquiryDocument[]): Map<string, string>;
export function unsettledInquiries(
  migration: Record<string, unknown>, statuses: Map<string, string>,
): Array<{ inquiry: string; status: string }>;
export function unsettledInquiryMessage(
  file: string, label: string, state: string, unsettled: Array<{ inquiry: string; status: string }>,
): string | null;
export function migrationInquiryFindings(
  documents: MigrationInquiryDocument[],
): { warnings: Array<{ file: string; message: string }> };
