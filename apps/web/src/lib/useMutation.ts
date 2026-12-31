/**
 * The app's useMutation: React Query's, but a press always runs the newest mutationFn and callbacks.
 *
 * React Query hands a mutation its new options only in an effect after the screen updates. A press
 * that lands in between (a search result or loaded data has just appeared) runs the function from
 * the render before, with the values from before: #1341 saved every old payment instead of the
 * ones a search had found. Here the functions are read from the last committed render, so whatever
 * the screen shows is what is saved. Import useMutation from here, never from @tanstack/react-query
 * (fresh-mutation-guard.test.ts).
 */
import { useLayoutEffect, useRef } from 'react';
import {
  useMutation as useQueryMutation,
  type DefaultError,
  type QueryClient,
  type UseMutationOptions,
  type UseMutationResult,
} from '@tanstack/react-query';

const CALLBACKS = ['mutationFn', 'onMutate', 'onSuccess', 'onError', 'onSettled'] as const;

export function useMutation<TData = unknown, TError = DefaultError, TVariables = void, TOnMutateResult = unknown>(
  options: UseMutationOptions<TData, TError, TVariables, TOnMutateResult>,
  queryClient?: QueryClient,
): UseMutationResult<TData, TError, TVariables, TOnMutateResult> {
  const latest = useRef(options);
  // A layout effect runs as the render is committed, before any later press can be handled.
  useLayoutEffect(() => {
    latest.current = options;
  });
  // Every callback is always set, so a press uses the newest render's even where an older one had none.
  const fresh = { ...options } as Record<string, unknown>;
  for (const name of CALLBACKS) {
    fresh[name] = (...args: unknown[]) => {
      const call = latest.current[name] as ((...a: unknown[]) => unknown) | undefined;
      if (!call && name === 'mutationFn') throw new Error('No mutationFn found');
      return call?.(...args);
    };
  }
  return useQueryMutation(fresh as UseMutationOptions<TData, TError, TVariables, TOnMutateResult>, queryClient);
}
