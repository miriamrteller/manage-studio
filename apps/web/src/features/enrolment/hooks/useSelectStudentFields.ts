import { useState } from 'react';
import { NO_CAME_FROM } from '@/features/client-sources/cameFromValue';

/**
 * The typed-in values of the "who is enrolling" step (new student, new adult,
 * guardian). Kept in one place so they survive moving between sub-screens.
 */
export function useSelectStudentFields() {
  const [studentName, setStudentName] = useState('');
  const [studentDob, setStudentDob] = useState('');
  const [adultName, setAdultName] = useState('');
  const [adultEmail, setAdultEmail] = useState('');
  const [adultPhone, setAdultPhone] = useState('');
  const [adultDob, setAdultDob] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  /** Asked only when the studio adds them. */
  const [cameFrom, setCameFrom] = useState(NO_CAME_FROM);

  return {
    studentName,
    setStudentName,
    studentDob,
    setStudentDob,
    adultName,
    setAdultName,
    adultEmail,
    setAdultEmail,
    adultPhone,
    setAdultPhone,
    adultDob,
    setAdultDob,
    guardianName,
    setGuardianName,
    guardianEmail,
    setGuardianEmail,
    guardianPhone,
    setGuardianPhone,
    cameFrom,
    setCameFrom,
  };
}

export type SelectStudentFields = ReturnType<typeof useSelectStudentFields>;
