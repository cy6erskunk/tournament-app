import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DELETE, POST, PUT } from './route';
import { deleteMatch } from '@/database/deleteMatch';
import { addMatch } from '@/database/addMatch';
import { updateMatch } from '@/database/updateMatch';
import { getSession } from '@/helpers/getsession';
import { getWithdrawnPlayers } from '@/database/setPlayerWithdrawn';

// Mock dependencies
vi.mock('@/database/deleteMatch', () => ({
    deleteMatch: vi.fn(),
}));
vi.mock('@/database/addMatch', () => ({
    addMatch: vi.fn(),
}));
vi.mock('@/database/updateMatch', () => ({
    updateMatch: vi.fn(),
}));

vi.mock('@/database/setPlayerWithdrawn', () => ({
    getWithdrawnPlayers: vi.fn(async () => ({ success: true, value: [] })),
}));
vi.mock('@/helpers/getsession', () => ({
    getSession: vi.fn(),
}));

describe('DELETE /api/matches', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('should succeed when deleting a match even if winner is null (Fix for Bug #44)', async () => {
        // Mock session to be valid with admin role
        (getSession as any).mockResolvedValue({ 
            success: true, 
            value: { name: 'admin', role: 'admin' } 
        });

        // Mock deleteMatch to return success
        (deleteMatch as any).mockResolvedValue({ success: true, value: 1 });

        const body = {
            match: 1,
            player1: "TEST",
            player1_hits: 0,
            player2: "TEST2",
            player2_hits: 5,
            winner: null,
            tournament_id: 2,
            round: 1
        };

        const request = new Request('http://localhost/api/matches', {
            method: 'DELETE',
            body: JSON.stringify(body),
        });

        const response = await DELETE(request);
        const text = await response.text();

        expect(response.status).toBe(200);
        expect(text).toBe("1");
        expect(deleteMatch).toHaveBeenCalledWith(expect.objectContaining({
            match: 1,
            tournament_id: 2,
            round: 1
        }));
    });

    it('should reject non-admin users', async () => {
        // Mock session with non-admin role
        (getSession as any).mockResolvedValue({ 
            success: true, 
            value: { name: 'user', role: 'user' } 
        });

        const body = {
            match: 1,
            player1: "TEST",
            player1_hits: 0,
            player2: "TEST2",
            player2_hits: 5,
            winner: null,
            tournament_id: 2,
            round: 1
        };

        const request = new Request('http://localhost/api/matches', {
            method: 'DELETE',
            body: JSON.stringify(body),
        });

        const response = await DELETE(request);
        
        expect(response.status).toBe(403);
        expect(deleteMatch).not.toHaveBeenCalled();
    });

    it('should reject unauthenticated users', async () => {
        // Mock session failure
        (getSession as any).mockResolvedValue({ success: false, error: 'No token' });

        const body = {
            match: 1,
            player1: "TEST",
            player1_hits: 0,
            player2: "TEST2",
            player2_hits: 5,
            winner: null,
            tournament_id: 2,
            round: 1
        };

        const request = new Request('http://localhost/api/matches', {
            method: 'DELETE',
            body: JSON.stringify(body),
        });

        const response = await DELETE(request);
        
        expect(response.status).toBe(403);
        expect(deleteMatch).not.toHaveBeenCalled();
    });
});

describe('POST /api/matches', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('should reject non-admin users', async () => {
        // Mock session with non-admin role
        (getSession as any).mockResolvedValue({ 
            success: true, 
            value: { name: 'user', role: 'user' } 
        });

        const body = {
            match: 1,
            player1: "TEST",
            player1_hits: 5,
            player2: "TEST2",
            player2_hits: 0,
            winner: "TEST",
            tournament_id: 2,
            round: 1
        };

        const request = new Request('http://localhost/api/matches', {
            method: 'POST',
            body: JSON.stringify(body),
        });

        const response = await POST(request);
        
        expect(response.status).toBe(403);
        expect(addMatch).not.toHaveBeenCalled();
    });

    it('should allow admin users to add matches', async () => {
        // Mock session with admin role
        (getSession as any).mockResolvedValue({ 
            success: true, 
            value: { name: 'admin', role: 'admin' } 
        });

        // Mock addMatch to return success
        (addMatch as any).mockResolvedValue({ success: true, value: { id: 1 } });

        const body = {
            match: 1,
            player1: "TEST",
            player1_hits: 5,
            player2: "TEST2",
            player2_hits: 0,
            winner: "TEST",
            tournament_id: 2,
            round: 1
        };

        const request = new Request('http://localhost/api/matches', {
            method: 'POST',
            body: JSON.stringify(body),
        });

        const response = await POST(request);
        
        expect(response.status).toBe(200);
        expect(addMatch).toHaveBeenCalledWith(expect.objectContaining({
            match: 1,
            winner: "TEST"
        }));
        expect(getWithdrawnPlayers).toHaveBeenCalledWith(2, ["TEST", "TEST2"]);
    });

    const adminPost = () => {
        (getSession as any).mockResolvedValue({
            success: true,
            value: { name: 'admin', role: 'admin' }
        });
        return POST(new Request('http://localhost/api/matches', {
            method: 'POST',
            body: JSON.stringify({
                match: 1, player1: "TEST", player1_hits: 5, player2: "TEST2",
                player2_hits: 0, winner: "TEST", tournament_id: 2, round: 1
            }),
        }));
    };

    it('rejects a bout with a withdrawn fencer (409)', async () => {
        vi.mocked(getWithdrawnPlayers).mockResolvedValueOnce({ success: true, value: ["TEST2"] });
        const response = await adminPost();
        expect(response.status).toBe(409);
        expect(await response.text()).toBe("Withdrawn: TEST2");
        expect(addMatch).not.toHaveBeenCalled();
    });

    it('fails (500) when the withdrawal check fails', async () => {
        vi.mocked(getWithdrawnPlayers).mockResolvedValueOnce({ success: false, error: "db down" });
        const response = await adminPost();
        expect(response.status).toBe(500);
        expect(addMatch).not.toHaveBeenCalled();
    });

    it('returns 409 with a readable body on a unique violation', async () => {
        vi.mocked(addMatch).mockResolvedValueOnce({
            success: false,
            error: { value: "These fencers already have a match in this round", code: 23505 },
        });
        const response = await adminPost();
        expect(response.status).toBe(409);
        expect(await response.text()).toBe("These fencers already have a match in this round");
    });

    it('returns 400 with a readable body on other insert errors', async () => {
        vi.mocked(addMatch).mockResolvedValueOnce({
            success: false,
            error: { value: "The match could not be saved" },
        });
        const response = await adminPost();
        expect(response.status).toBe(400);
        expect(await response.text()).toBe("The match could not be saved");
    });
});

describe('PUT /api/matches', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('should reject non-admin users', async () => {
        // Mock session with non-admin role
        (getSession as any).mockResolvedValue({ 
            success: true, 
            value: { name: 'user', role: 'user' } 
        });

        const body = {
            match: 1,
            player1: "TEST",
            player1_hits: 5,
            player2: "TEST2",
            player2_hits: 3,
            winner: "TEST",
            tournament_id: 2,
            round: 1
        };

        const request = new Request('http://localhost/api/matches', {
            method: 'PUT',
            body: JSON.stringify(body),
        });

        const response = await PUT(request);
        
        expect(response.status).toBe(403);
        expect(updateMatch).not.toHaveBeenCalled();
    });

    it('should allow admin users to update matches', async () => {
        // Mock session with admin role
        (getSession as any).mockResolvedValue({ 
            success: true, 
            value: { name: 'admin', role: 'admin' } 
        });

        // Mock updateMatch to return success
        (updateMatch as any).mockResolvedValue({ success: true, value: { id: 1 } });

        const body = {
            match: 1,
            player1: "TEST",
            player1_hits: 5,
            player2: "TEST2",
            player2_hits: 3,
            winner: "TEST",
            tournament_id: 2,
            round: 1
        };

        const request = new Request('http://localhost/api/matches', {
            method: 'PUT',
            body: JSON.stringify(body),
        });

        const response = await PUT(request);
        
        expect(response.status).toBe(200);
        expect(updateMatch).toHaveBeenCalledWith(expect.objectContaining({
            match: 1,
            winner: "TEST"
        }));
    });

    const adminPut = () => {
        vi.mocked(getSession).mockResolvedValue({
            success: true,
            value: { name: 'admin', role: 'admin' }
        } as any);
        return PUT(new Request('http://localhost/api/matches', {
            method: 'PUT',
            body: JSON.stringify({
                match: 1, player1: "TEST", player1_hits: 5, player2: "TEST2",
                player2_hits: 3, winner: "TEST", tournament_id: 2, round: 1
            }),
        }));
    };

    it('returns 409 with a readable body on a unique violation', async () => {
        vi.mocked(updateMatch).mockResolvedValueOnce({
            success: false,
            error: { value: "These fencers already have a match in this round", code: 23505 },
        });
        const response = await adminPut();
        expect(response.status).toBe(409);
        expect(await response.text()).toBe("These fencers already have a match in this round");
    });

    it('returns 400 with a readable body on other update errors', async () => {
        vi.mocked(updateMatch).mockResolvedValueOnce({
            success: false,
            error: { value: "The match could not be saved" },
        });
        const response = await adminPut();
        expect(response.status).toBe(400);
        expect(await response.text()).toBe("The match could not be saved");
    });
});
