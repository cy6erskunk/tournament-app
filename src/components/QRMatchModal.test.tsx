import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import QRMatchModal from './QRMatchModal';
import type { Player } from '@/types/Player';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('./QRMatchCode', () => ({ default: () => null }));

const fencer = (name: string, withdrawn = false): Player => ({
  player: { player_name: name, tournament_id: 1, bracket_match: null, bracket_seed: null, pool_id: null, withdrawn },
  matches: [],
});

const context = {
  tournament: { id: 1, name: 'T', date: new Date() },
  players: [] as (Player | null)[],
  activeRound: 1,
  rounds: [] as { id: number; round_order: number }[],
};
vi.mock('@/context/TournamentContext', () => ({
  useTournamentContext: () => context,
}));

const optionValues = (select: HTMLElement) =>
  Array.from(select.querySelectorAll('option')).map((o) => o.getAttribute('value')).filter(Boolean);

describe('QRMatchModal - withdrawn fencers', () => {
  beforeEach(() => {
    context.players = [fencer('Alice'), fencer('Wes', true), fencer('Bob'), null];
  });

  it('offers withdrawn fencers neither as player 1 nor as player 2', () => {
    render(<QRMatchModal closeModal={vi.fn()} />);
    const [p1, p2] = screen.getAllByRole('combobox');
    expect(optionValues(p1)).toEqual(['Alice', 'Bob']);
    expect(optionValues(p2)).toEqual(['Alice', 'Bob']);
  });

  it('leaves a withdrawn fencer out of the opponents of a given player', () => {
    render(<QRMatchModal closeModal={vi.fn()} player1={context.players[0]!} />);
    expect(optionValues(screen.getByRole('combobox'))).toEqual(['Bob']);
  });
});
