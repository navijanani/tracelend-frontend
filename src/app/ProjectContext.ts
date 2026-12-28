import { useOutletContext } from 'react-router-dom';
import type { Project } from '../api/schemas';

/** The project the current page belongs to (checked by ProjectScope). */
export function useCurrentProject(): Project {
  return useOutletContext<Project>();
}
