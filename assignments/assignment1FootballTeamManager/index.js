import Joi from "joi";
import express from "express";
import compression from "compression";
import dotenv from "dotenv";
import env from "env-var";
import { Db, MongoClient } from "mongodb";

const MONGO_DB_URL = "mongodb://localhost:27017/";
const DB_NAME = "football_teams";
const MIN_NAME_LEN = 2;
const MIN_TEAM_BUDGET = 1000000;
const MIN_NATIONALITY_LEN = 3;
const MAX_NATIONALITY_LEN = 30;
const LOWEST_PLAYER_NUMBER = 1;
const GREATEST_PLAYER_NUMBER = 99;
const MIN_PLAYER_BUDGET = 100000;
const MIN_PLAYERS_PER_TEAM = 0;
const MAX_PLAYERS_PER_TEAM = 5;
const DbCollections = Object.freeze({
    Teams: "teams",
    Players: "players",
});
const EnvironmentVariableNames = Object.freeze({
    PORT: "PORT",
});
const ValidUrlAddresses = Object.freeze({
    CreateTeam: "/create/team",
    CreatePlayer: "/create/player",
    AddPlayer: "/add",
    GetTeamPlayers: "/get/players", // GET
    GetPlayer: "/get/player", // GET
    GetTopBrazilPlayers: "/get/teams/top/brazli", // GET
    UpdatePlayerTeam: "/update/player/team", // PUT
    DeletePlayer: "/delete/player", // DELETE
    DeleteTeam: "/delete/team", // DELETE
    General: "/{*splat}", // GET
});
const HttpResCodes = Object.freeze({
    Accepted: 202,
    BadRequest: 400,
    NotFound: 404,
    Conflict: 409,
    InternalServerError: 500,
});

const getConfig = () => {
    const environmentVariables = dotenv.config();

    return environmentVariables.parsed;
};

const connectToDb = async (client) => {
    try {
        const con = await client.connect();

        return con.db(DB_NAME);
    } catch (err) {
        throw new Error(`Error whlie connecting to MongoDB: ${err}`);
    }
};

const validateTeamData = async (req, res, schema) => {
    const team = req.body;

    if (team === undefined) return res.status(HttpResCodes.BadRequest).send("New team wasn't given. Try a real team");

    try {
        await schema.validateAsync(team);
    } catch (err) {
        return res.status(HttpResCodes.BadRequest).send(`
            400! Some details on team are missing or invalid.
            All errors: ${err.details.map((detail) => detail.message)}
        `);
    }

    return true;
};

const teamExists = async (res, teamName, client) => {
    try {
        const db = await connectToDb(client);

        const teamsColl = db.collection(DbCollections.Teams);

        const foundTeam = await teamsColl.findOne({ name: teamName });

        return foundTeam !== null;
    } catch (err) {
        return res.status(HttpResCodes.InternalServerError).send("500! Couldn't search for team in database");
    }
};

const addTeam = async (res, team, client) => {
    try {
        const db = await connectToDb(client);

        const teamsColl = db.collection(DbCollections.Teams);

        await teamsColl.insertOne(team);
    } catch (err) {
        return res.status(HttpResCodes.InternalServerError).send("500! Couldn't add team to database");
    }

    return true;
};

const validatePlayerData = async (req, res, schema) => {
    const player = req.body;

    if (player === undefined) return res.status(HttpResCodes.BadRequest).send("Player wasn't given. Try a real player");

    try {
        await schema.validateAsync(player);
    } catch (err) {
        return res.status(HttpResCodes.BadRequest).send(`
            400! Some details on team are missing or invalid.
            All errors: ${err.details.map((detail) => detail.message)}
        `);
    }

    return true;
};

const playerExists = async (res, player, client) => {
    try {
        const db = await connectToDb(client);

        const playersColl = db.collection(DbCollections.Players);

        const playerFirstName = player.firstName;

        const playerLastName = player.lastName;

        const foundPlayer = await playersColl.findOne({
            firstName: playerFirstName,
            lastName: playerLastName,
        });

        return foundPlayer !== null;
    } catch (err) {
        return res.status(HttpResCodes.InternalServerError).send("500! Couldn't search for player in database.");
    }
};

const addPlayer = async (player, client) => {
    try {
        const db = await connectToDb(client);

        const playersColl = db.collection(DbCollections.Players);

        await playersColl.insertOne(player);
    } catch (err) {
        return res.status(HttpResCodes.InternalServerError).send("Couldn't add player to database");
    }

    return true;
};

const validateTeamAndPlayerNames = async (req, res, schema) => {
    const teamPlayerNames = req.body;

    if (teamPlayerNames === undefined)
        return res.status(HttpResCodes.BadRequest).send("Player and team names weren't given. Try again");

    const { playerName, teamName } = teamPlayerNames;

    if (playerName === undefined || teamName === undefined)
        return res
            .status(HttpResCodes.BadRequest)
            .send("No player or team name was givenb. Please enter names for both");

    try {
        await schema.validateAsync(playerName);

        await schema.validateAsync(teamName);
    } catch (err) {
        return res.status(HttpResCodes.Accepted).send(`
            400! Validation problems with team or player names.
            All errors: ${err.details.map((detail) => detail.message)}
        `);
    }

    return true;
};

const findTeamWithName = async (teamsColl, teamName) => {
    return await teamsColl.findOne({ name: teamName });
};

const findFirstAndLastNames = async (playersColl, playerName) => {
    const allPlayers = await playersColl.find().toArray();

    return await allPlayers.find((player) => {
        const playerFirstName = player.firstName;

        const playerLastName = player.lastName;

        return `${playerFirstName} ${playerLastName}` === playerName;
    });
};

const addPlayerToTeam = async (res, teamName, playerName, client) => {
    try {
        const db = await connectToDb(client);

        const playersColl = db.collection(DbCollections.Players);

        const teamsColl = db.collection(DbCollections.Teams);

        const player = await findFirstAndLastNames(playersColl, playerName);

        if (player === undefined) return res.status(HttpResCodes.NotFound).send("404! Requested player doesn't exist");

        const playerFirstName = player.firstName;

        const playerLastName = player.lastName;

        const playerTeam = player.playerTeam;

        if (playerTeam === teamName) return res.status(HttpResCodes.Conflict).send("409! Player is already on team");

        const teamWithName = await findTeamWithName(teamsColl, teamName);

        if (teamWithName === undefined) return res.status(HttpResCodes.NotFound).send("404! Team doesn't exist");

        if (teamWithName.count === MAX_PLAYERS_PER_TEAM)
            return res.status(HttpResCodes.Conflict).send("409! There are enough players, can't add more.");

        await playersColl.updateOne({ firstName: playerFirstName, lastName: playerLastName }, [
            { $addFields: { playerTeam: teamName } },
        ]);

        await teamsColl.updateOne({ name: teamName }, [{ $set: { count: teamWithName.count + 1 } }]);

        return res.status(HttpResCodes.Accepted).send(`
            Player ${playerName} is now a member of team ${teamName}!
        `);
    } catch (err) {
        return res.status(HttpResCodes.InternalServerError).send("500! Couldn't add player to team");
    }
};

const validatePlayersSearchParams = async (req, res, nameSchema) => {
    const queryParams = req.query;

    const team = queryParams.team;

    if (team !== undefined) {
        try {
            await nameSchema.validateAsync(team);
        } catch (err) {
            return res.status(HttpResCodes.BadRequest).send(`
                ERROR: Team name is invalid. Reason: ${err.details.map((detail) => detail.message)}
            `);
        }

        return true;
    }

    const playersNumSchema = Joi.number().integer().min(MIN_PLAYERS_PER_TEAM).max(MAX_PLAYERS_PER_TEAM);

    const playersNum = queryParams.playersNum;

    if (playersNum === undefined) return res.status(HttpResCodes.BadRequest).send("No players number was given");

    try {
        await playersNumSchema.validateAsync(playersNum);
    } catch (err) {
        return res
            .status(HttpResCodes.BadRequest)
            .send("Players number must be an integer between 0 to 5 included. Try again");
    }

    return true;
};

const findTeamWithExactNameAndNum = async (res, team, playersNum, client) => {
    try {
        const db = await connectToDb(client);

        const teamsColl = db.collection(DbCollections.Teams);

        const teamWithExactNum = await teamsColl.findOne({ name: team, count: { $gte: playersNum } });

        return teamWithExactNum !== null;
    } catch (err) {
        return res.status(HttpResCodes.InternalServerError).send("500! Error while retrieving data from database");
    }
};

const getTeamPlayers = async (team, client) => {
    try {
        const db = await connectToDb(client);

        const playersColl = db.collection(DbCollections.Players);

        return await playersColl.find({ playerTeam: team }).toArray();
    } catch (err) {
        return [];
    }
};

const getTeamsWithGreaterOrEqualNum = async (num, client) => {
    try {
        const db = await connectToDb(client);

        const teamsColl = db.collection(DbCollections.Teams);

        return await teamsColl
            .aggregate([
                { $match: { count: { $gte: num } } },
                {
                    $lookup: {
                        from: DbCollections.Players,
                        localField: "name",
                        foreignField: "playerTeam",
                        as: "playersInTeam",
                    },
                },
            ])
            .toArray();
    } catch (err) {
        return [];
    }
};

const getPlayers = async (req, res, client) => {
    const queryParams = req.query;

    const team = queryParams.team;

    const playersNumStr = queryParams.playersNum;

    if (team !== undefined) {
        if (playersNumStr === undefined) {
            const teamPlayers = await getTeamPlayers(team, client);

            if (teamPlayers.length === 0)
                return res.status(HttpResCodes.NotFound).send(`
                No user was found in team ${team}.
            `);

            return res.status(HttpResCodes.Accepted).send(JSON.stringify(teamPlayers));
        }

        const playersNum = Number(playersNumStr);

        if (isNaN(playersNum))
            return res.status(HttpResCodes.BadRequest).send("Given number is not a number. Insert a valid one");

        const foundTeam = await findTeamWithExactNameAndNum(res, team, playersNum, client);

        if (foundTeam === false)
            return res.status(HttpResCodes.NotFound).send(`
                No team called ${team} was found.
            `);
        else if (foundTeam === true) {
            const teamPlayers = await getTeamPlayers(team, client);

            if (teamPlayers.length === 0)
                return res.status(HttpResCodes.NotFound).send(`
                No user was found in team ${team}.
            `);

            return res.status(HttpResCodes.Accepted).send(JSON.stringify(teamPlayers));
        } else return;
    }

    const playersNum = Number(playersNumStr);

    if (playersNum < MIN_PLAYERS_PER_TEAM || playersNum > MAX_PLAYERS_PER_TEAM)
        return res.status(HttpResCodes.BadRequest).send("Players number is not a valid number for team players");

    const allTeamsWithNumOrGreater = await getTeamsWithGreaterOrEqualNum(playersNum, client);

    console.log(allTeamsWithNumOrGreater);

    if (allTeamsWithNumOrGreater.length === 0)
        return res.status(HttpResCodes.NotFound).send(`
            404! Couldn't find a single team with a players number that is greater than or equal to given one.
        `);

    return res.status(HttpResCodes.Accepted).send(JSON.stringify(allTeamsWithNumOrGreater));
};

const handleApp = async (app, client) => {
    app.use(compression());
    app.use(express.json());

    const nameSubschema = Joi.string().min(MIN_NAME_LEN);

    const budgetSubschema = Joi.number().integer().min(MIN_TEAM_BUDGET).required();

    const teamSchema = Joi.object({
        name: nameSubschema.required(),
        budget: budgetSubschema,
    });

    const nationalitySubschema = Joi.string().min(MIN_NATIONALITY_LEN).max(MAX_NATIONALITY_LEN).required();

    const playerNumberSubschema = Joi.number()
        .integer()
        .min(LOWEST_PLAYER_NUMBER)
        .max(GREATEST_PLAYER_NUMBER)
        .required();

    const playerCostSubschema = Joi.number().integer().min(MIN_PLAYER_BUDGET).required();

    const playerSchema = Joi.object({
        firstName: nameSubschema.required(),
        lastName: nameSubschema.required(),
        nationality: nationalitySubschema,
        number: playerNumberSubschema,
        cost: playerCostSubschema,
        playerTeam: nameSubschema,
    });

    app.use(ValidUrlAddresses.CreateTeam, async (req, res, next) => {
        const validatedTeam = await validateTeamData(req, res, teamSchema);

        if (validatedTeam) next();
    });

    app.post(ValidUrlAddresses.CreateTeam, async (req, res) => {
        const team = req.body;

        team.count = 0;

        const teamAlreadyExists = await teamExists(res, team.name, client);

        if (teamAlreadyExists === true) {
            return res.status(HttpResCodes.Conflict).send(`
                409! Team with same name already exists in database.
                Create a team with a name that isn't on database currently.
            `);
        } else if (teamAlreadyExists === false) {
            const addedTeam = await addTeam(res, team, client);

            if (addedTeam === true)
                return res.status(HttpResCodes.Accepted).send("Added team to database successfully!");
        } else return;
    });

    app.use(ValidUrlAddresses.CreatePlayer, async (req, res, next) => {
        const validatedPlayer = await validatePlayerData(req, res, playerSchema);

        if (validatedPlayer === true) next();
    });

    app.post(ValidUrlAddresses.CreatePlayer, async (req, res) => {
        const player = req.body;

        const playerAlreadyExists = await playerExists(res, player, client);

        if (playerAlreadyExists === true) {
            return res
                .status(HttpResCodes.Conflict)
                .send("409! Player with same name was already found. Try a different first or last name.");
        } else if (playerAlreadyExists === false) {
            const addedPlayer = await addPlayer(player, client);

            if (addedPlayer === true)
                return res.status(HttpResCodes.Accepted).send("Added player to database successfully!");
        } else return;
    });

    app.use(ValidUrlAddresses.AddPlayer, async (req, res, next) => {
        const validatedNames = await validateTeamAndPlayerNames(req, res, nameSubschema);

        if (validatedNames === true) next();
    });

    app.put(ValidUrlAddresses.AddPlayer, async (req, res) => {
        const teamPlayerNames = req.body;

        const { playerName, teamName } = teamPlayerNames;

        await addPlayerToTeam(res, teamName, playerName, client);
    });

    app.use(ValidUrlAddresses.GetTeamPlayers, async (req, res, next) => {
        const validatedQueryParams = await validatePlayersSearchParams(req, res, nameSubschema);

        if (validatedQueryParams === true) next();
    });

    app.get(ValidUrlAddresses.GetTeamPlayers, async (req, res) => {
        await getPlayers(req, res, client);
    });

    app.all(ValidUrlAddresses.General, (req, res) => {
        return res.status(HttpResCodes.NotFound).send("404! Page not found");
    });

    app.use(async (err, req, res, next) => {
        console.error(err.stack);

        return res
            .status(HttpResCodes.InternalServerError)
            .send("Internal server error, couldn't continue processing information");
    });
};

export const main = async () => {
    const app = express();

    const client = new MongoClient(MONGO_DB_URL);

    await handleApp(app, client);

    getConfig();

    const port = env.get(EnvironmentVariableNames.PORT).asInt();

    app.listen(port, () => {
        console.log(`Server running at http://localhost:${port}`);
    });
};

main();

export {
    getConfig,
    connectToDb,
    validateTeamData,
    teamExists,
    addTeam,
    validatePlayerData,
    playerExists,
    addPlayer,
    validateTeamAndPlayerNames,
    findFirstAndLastNames,
    addPlayerToTeam,
    validatePlayersSearchParams,
    getPlayers,
    handleApp,
};
