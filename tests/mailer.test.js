'use strict';

/**
 * Tests for the mailer module.
 * Uses a mock transport so no real SMTP connection is made.
 */

const { sendImmediatePost, sendDigest, resetTransport } = require('../src/mailer');

afterEach(() => {
  resetTransport();
});

/** Build a simple in-memory transport that records sent messages. */
function createMockTransport() {
  const sent = [];
  return {
    sent,
    sendMail: jest.fn(async (opts) => {
      sent.push(opts);
      return { messageId: 'mock-id' };
    }),
  };
}

const mockFeed = {
  platform: 'x',
  account_name: 'NASA',
  account_url: 'https://x.com/nasa',
};

const mockPost = {
  content: 'Hubble captures a new nebula!',
  url: 'https://x.com/nasa/status/1234567890',
  image_url: null,
};

describe('sendImmediatePost', () => {
  test('sends one email with correct subject and recipient', async () => {
    const transport = createMockTransport();
    await sendImmediatePost({ to: 'alice@example.com', post: mockPost, feed: mockFeed }, transport);
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
    const msg = transport.sent[0];
    expect(msg.to).toBe('alice@example.com');
    expect(msg.subject).toContain('NASA');
    expect(msg.html).toContain('Hubble captures');
    expect(msg.html).toContain('https://x.com/nasa/status/1234567890');
  });

  test('includes image tag when image_url is set', async () => {
    const transport = createMockTransport();
    const postWithImage = { ...mockPost, image_url: 'https://example.com/img.jpg' };
    await sendImmediatePost({ to: 'alice@example.com', post: postWithImage, feed: mockFeed }, transport);
    expect(transport.sent[0].html).toContain('<img');
  });

  test('does not include image tag when image_url is null', async () => {
    const transport = createMockTransport();
    await sendImmediatePost({ to: 'alice@example.com', post: mockPost, feed: mockFeed }, transport);
    expect(transport.sent[0].html).not.toContain('<img');
  });
});

describe('sendDigest', () => {
  test('does not send when posts array is empty', async () => {
    const transport = createMockTransport();
    await sendDigest({ to: 'alice@example.com', posts: [], feed: mockFeed, frequency: 'daily' }, transport);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  test('sends one digest email for multiple posts', async () => {
    const transport = createMockTransport();
    const posts = [mockPost, { ...mockPost, content: 'Second post', url: 'https://x.com/nasa/status/2' }];
    await sendDigest({ to: 'bob@example.com', posts, feed: mockFeed, frequency: 'daily' }, transport);
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
    const msg = transport.sent[0];
    expect(msg.subject).toContain('[daily]');
    expect(msg.subject).toContain('2');
    expect(msg.html).toContain('Hubble captures');
    expect(msg.html).toContain('Second post');
  });

  test('subject uses singular "post" for one item', async () => {
    const transport = createMockTransport();
    await sendDigest({ to: 'bob@example.com', posts: [mockPost], feed: mockFeed, frequency: 'weekly' }, transport);
    expect(transport.sent[0].subject).toContain('1 new post)');
  });
});
