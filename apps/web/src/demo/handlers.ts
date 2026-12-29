/**
 * Every RPC and Edge Function the example studios answer, in one place: the demo client
 * uses it, and coverage.test.ts checks it against what the app calls.
 */
import type { FunctionHandler, RpcHandler } from './fakeSupabase';
import { baseFunctions } from './functions';
import { baseRpcs } from './rpcs';
import { extraFunctions, extraRpcs } from './extensions';
import { danceFunctions, danceRpcs } from './dance';
import { leadFunctions, leadRpcs } from './leads';
import { setupFunctions, setupRpcs } from './setup';
import { owedFunctions } from './owed';
import { receiptFunctions } from './receipts';
import { importedReceiptFunctions, importedReceiptRpcs } from './importedReceipts';
import { scheduleRpcs } from './schedule';
import { assistantFunctions } from './assistant';
import { bookingFunctions, bookingRpcs } from './booking';
import { guestEnrolmentFunctions, guestEnrolmentRpcs } from './guestEnrolment';
import { blastRpcs } from './notificationBlast';

export const DEMO_RPCS: Record<string, RpcHandler> = {
  ...baseRpcs,
  ...extraRpcs,
  ...danceRpcs,
  ...leadRpcs,
  ...setupRpcs,
  ...scheduleRpcs,
  ...bookingRpcs,
  ...guestEnrolmentRpcs,
  ...blastRpcs,
  ...importedReceiptRpcs,
};

export const DEMO_FUNCTIONS: Record<string, FunctionHandler> = {
  ...baseFunctions,
  ...extraFunctions,
  ...danceFunctions,
  ...leadFunctions,
  ...setupFunctions,
  ...owedFunctions,
  ...receiptFunctions,
  ...importedReceiptFunctions,
  ...assistantFunctions,
  ...bookingFunctions,
  ...guestEnrolmentFunctions,
};
