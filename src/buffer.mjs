// Minimal Buffer GraphQL client (https://developers.buffer.com)
const API = 'https://api.buffer.com';

export async function gql(key, query, variables = {}) {
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.errors) throw new Error(`Buffer API ${res.status}: ${JSON.stringify(json.errors || json).slice(0, 600)}`);
  return json.data;
}

export async function listChannels(key) {
  const acc = await gql(key, `query { account { organizations { id name } } }`);
  const out = [];
  for (const org of acc.account.organizations) {
    const d = await gql(key, `query($o: OrganizationId!) { channels(input: { organizationId: $o }) { id name service type isDisconnected } }`, { o: org.id });
    for (const c of d.channels) out.push({ ...c, organizationId: org.id });
  }
  return out;
}

export async function createPost(key, input) {
  const d = await gql(key, `mutation($input: CreatePostInput!) {
    createPost(input: $input) {
      ... on PostActionSuccess { post { id dueAt } }
      ... on MutationError { message }
    }
  }`, { input });
  const r = d.createPost;
  if (r.message) throw new Error('Buffer createPost: ' + r.message);
  return r.post;
}

export async function countScheduledPosts(key, organizationId, channelId) {
  let total = 0, after = null;
  for (;;) {
    const vars = { o: organizationId, c: [channelId] };
    const afterArg = after ? ', $after: String' : '';
    const afterPass = after ? ', after: $after' : '';
    if (after) vars.after = after;
    const d = await gql(key, `query($o: OrganizationId!, $c: [ChannelId!]${afterArg}) {
      posts(first: 100${afterPass}, input: { organizationId: $o, filter: { status: [scheduled], channelIds: $c } }) {
        edges { node { id } }
        pageInfo { hasNextPage endCursor }
      }
    }`, vars);
    const conn = d.posts;
    total += conn.edges.length;
    if (!conn.pageInfo.hasNextPage) break;
    after = conn.pageInfo.endCursor;
  }
  return total;
}
