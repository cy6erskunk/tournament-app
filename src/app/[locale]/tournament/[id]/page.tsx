import Navbar from "@/components/navbar";
import TournamentButtons from "@/components/Tournaments/TournamentButtons";
import { TournamentContextProvider } from "@/context/TournamentContext";
import TournamentInfo from "@/components/Tournaments/TournamentInfo";
import { getSession } from "@/helpers/getsession";
import { notFound, redirect } from "next/navigation";
import TournamentNavbarContent from "@/components/tournamentNavbarContent";
import { getTournamentWithId } from "@/database/getTournament";
import { parseTournamentIdParam } from "@/helpers/tournamentId";
import { TOURNAMENT_NOT_FOUND } from "@/helpers/actionErrors";

interface PageProps {
  params: Promise<{ id: string }>;
}

const Page = async ({ params }: PageProps) => {
  const { id } = await params;
  const tournamentId = parseTournamentIdParam(id);
  if (tournamentId === null) {
    notFound();
  }
  const [tournamentResult, session] = await Promise.all([
    getTournamentWithId(tournamentId),
    getSession(),
  ]);

  if (!tournamentResult.success) {
    // Don't reveal whether a tournament exists to unauthenticated users
    if (!session.success) {
      redirect("/");
    }
    if (tournamentResult.error === TOURNAMENT_NOT_FOUND) {
      notFound();
    }
    // A failed lookup isn't a missing tournament: let the error boundary show it
    throw new Error(tournamentResult.error);
  }

  const tournament = tournamentResult.value;

  if (!session.success && !tournament.public_results) {
    redirect("/");
  }

  return (
    <>
      <TournamentContextProvider initialTournament={tournament}>
        <Navbar>
          <TournamentNavbarContent />
        </Navbar>
        <TournamentButtons />
        <TournamentInfo />
      </TournamentContextProvider>
    </>
  );
};

export default Page;
