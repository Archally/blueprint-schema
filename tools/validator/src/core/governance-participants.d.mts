export function inquiryResolutionDisagrees(status: unknown, resolved: unknown): boolean;
export function inquiryIsSettled(status: unknown, resolved: unknown): boolean;
export function readInquiryAddressee(value: unknown): {
  kind: 'actor' | 'team' | 'name';
  identity: string;
  name?: string;
} | undefined;
export function acceptedDecisionNeedsMaker(status: unknown, participants: unknown): boolean;
export function inquiryRecipientsMissingCurrent(value: unknown): NonNullable<ReturnType<typeof readInquiryAddressee>>[];
