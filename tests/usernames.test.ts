import assert from "node:assert/strict";
import test from "node:test";
import {
  isEmailIdentifier,
  isValidEmail,
  isValidUsername,
  normalizeUsername,
  usernameKey,
} from "../src/lib/username";

test("isValidUsername accepts Chinese, ASCII letters, digits, underscore and dash (2-32 chars)", () => {
  assert.equal(isValidUsername("alice"), true);
  assert.equal(isValidUsername("明轩_2026"), true);
  assert.equal(isValidUsername("a-b_c"), true);
  assert.equal(isValidUsername("a1"), true);
  assert.equal(isValidUsername("a".repeat(32)), true);
});

test("isValidUsername rejects invalid lengths and forbidden characters", () => {
  assert.equal(isValidUsername("a"), false);
  assert.equal(isValidUsername("a".repeat(33)), false);
  assert.equal(isValidUsername(""), false);
  assert.equal(isValidUsername("alice@example.com"), false);
  assert.equal(isValidUsername("alice chen"), false);
  assert.equal(isValidUsername("alice.chen"), false);
  assert.equal(isValidUsername("alice!"), false);
});

test("normalizeUsername and usernameKey trim and lowercase for lookup keys", () => {
  assert.equal(normalizeUsername("  MingXuan  "), "MingXuan");
  assert.equal(usernameKey("  MingXuan  "), "mingxuan");
  assert.equal(usernameKey("阿明"), "阿明");
});

test("isEmailIdentifier distinguishes email vs username login input", () => {
  assert.equal(isEmailIdentifier("690322603@qq.com"), true);
  assert.equal(isEmailIdentifier("MingXuan"), false);
  assert.equal(isEmailIdentifier("  alice@example.com "), true);
});

test("isValidEmail validates email formats", () => {
  assert.equal(isValidEmail("user@example.com"), true);
  assert.equal(isValidEmail("  user.name+tag@sub.example.co  "), true);
  assert.equal(isValidEmail("not-an-email"), false);
  assert.equal(isValidEmail("a@b"), false);
  assert.equal(isValidEmail("a b@example.com"), false);
});
