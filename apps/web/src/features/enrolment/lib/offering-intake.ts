import type { ClassAgeContext } from './check-requirements';
import { isAdultAge } from '@shared/age';

/** Offerings with minimum age 18+ are self-enrolment (personal details only). */
export function isAdultOffering(ageBand: ClassAgeContext | null | undefined): boolean {
  return ageBand?.min_age != null && isAdultAge(ageBand.min_age);
}
