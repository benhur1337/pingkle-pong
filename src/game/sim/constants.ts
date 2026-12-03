import court from "../../../assets/court.json";

// Court geometry (metres). Shared with the Blender asset script via assets/court.json.
export const COURT_W = court.width;
export const COURT_L = court.length;
export const HALF_W = COURT_W / 2;
export const HALF_L = COURT_L / 2;
export const KITCHEN = court.kitchen;
export const NET_H = court.netHeight;
export const NET_HALF_W = HALF_W + court.postOffset;
export const RUNOFF_X = court.runoffX;
export const RUNOFF_Z = court.runoffZ;

// Simulation
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const GRAVITY = 9.8;

// Ball
export const BALL_R = 0.08;
/**
 * Linear air drag (1/s). A wiffle ball leaves the paddle fast and slows down
 * quickly; linear drag keeps that feel while staying exactly solvable.
 */
export const DRAG = 0.55;
export const BOUNCE_RESTITUTION = 0.62;
export const BOUNCE_FRICTION = 0.72;
export const ROLL_DECEL = 3;

// Player (a floating paddle)
export const PLAYER_SPEED = 4.8;
export const SWING_MOVE_FACTOR = 0.55;
export const PLAYER_MIN_Z = 0.35; // closest a player may get to the net
export const PADDLE_Y = 1.0;
export const SERVE_Z = HALF_L + 0.4;

// Swing timing (seconds since the swing started)
export const SWING_ACTIVE_START = 0.04;
export const SWING_ACTIVE_END = 0.22;
export const SWING_DURATION = 0.3; // animation length
export const SWING_LOCK = 0.36; // no new swing before this

// Reach box in the player's local frame (x = player's right, z = toward the net)
export const REACH_NEAR_X = -0.25;
export const REACH_FAR_X = 1.35;
export const REACH_BACK_Z = -0.7;
export const REACH_FRONT_Z = 1.1;
export const REACH_MAX_Y = 2.3;
export const SWEET_X = 0.6;
export const SWEET_Z = 0.3;

// Shots
export const AIM_X = HALF_W - 0.9;
export const DRIVE_SPEED_FORE = 13.5;
export const DRIVE_SPEED_BACK = 10.5;
export const DROP_SPEED = 6.5;
export const LOB_SPEED = 8;
export const SERVE_SPEED = 9.5;
export const SMASH_HEIGHT = 1.7;
export const SMASH_BOOST = 1.3;
export const NET_CLEARANCE = 0.14;
export const TIMING_ERROR_X = 2.0;
export const STRETCH_ERROR_Z = 2.4;
export const BACKHAND_ERROR_FACTOR = 0.6;

// Match flow
export const WIN_SCORE = 11;
export const WIN_MARGIN = 2;
export const COUNTDOWN_TIME = 3;
export const POINT_PAUSE = 1.8;
export const AUTO_SERVE_TIME = 10;
