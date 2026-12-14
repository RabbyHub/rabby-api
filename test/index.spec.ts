import mockAxios from 'jest-mock-axios';

import { OpenApiService } from '../src';
import type { WalletVersionInfoResponse } from '../src/types';
import { genSignParams, INITIAL_OPENAPI_URL } from '../src/utils';
import { SIGN_HDS } from '../src/const';
import { WebSignApiPlugin } from '../src/plugins/web-sign';

const MOCK_HF =
  'chrome-extension://obkcgnighkbncpmikckhjejibagknpee/bridge.html';

describe('rabby-api', () => {
  let service: OpenApiService;
  beforeEach(() => {
    service = new OpenApiService({
      store: {
        host: INITIAL_OPENAPI_URL,
        apiKey: null,
        apiTime: null,
      },
      plugin: WebSignApiPlugin,
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    mockAxios.reset();
  });

  it.each<WalletVersionInfoResponse>([
    {
      version: {
        id: '0.94.7',
        level: 2,
        changelog: '- Fixed bugs',
        changelog_cn: '- 修复问题',
      },
      latest_version: {
        id: '0.94.10',
        level: 1,
        changelog: '- Added new features',
        changelog_cn: '- 支持新功能',
      },
    },
    {
      version: null,
      latest_version: {
        id: '0.94.10',
        level: 1,
        changelog: '',
        changelog_cn: '',
      },
    },
    { version: null, latest_version: null },
  ])(
    'getVersionInfo preserves Chinese changelogs and nullable versions',
    async (data) => {
      const get = jest.fn().mockResolvedValue({ data });
      service.request = { get } as any;
      await expect(
        service.getVersionInfo({ version_id: '0.94.7' })
      ).resolves.toEqual(data);
      expect(get).toHaveBeenCalledWith('/v1/wallet/version_info', {
        params: { version_id: '0.94.7' },
      });
    }
  );

  it('getVersionInfo propagates request errors', async () => {
    const error = new Error('invalid version_id format');
    service.request = { get: jest.fn().mockRejectedValue(error) } as any;
    await expect(
      service.getVersionInfo({ version_id: 'invalid' })
    ).rejects.toThrow(error);
  });

  it('postSwap and postBridgeHistory send the scenario tag', async () => {
    const post = jest.fn().mockResolvedValue({ data: { success: true } });
    service.request = { post } as any;
    const tx = { from: '0x1', to: '0x2', data: '0x', value: '0x0' } as any;

    await service.postSwap({
      quote: {
        pay_token_id: 'eth',
        pay_token_amount: 1,
        receive_token_id: 'usdc',
        receive_token_amount: 2,
        slippage: 0.01,
      },
      dex_id: 'dex',
      tx_id: '0xhash',
      tx,
      tag: 'convert_dust',
    });
    await service.postBridgeHistory({
      aggregator_id: 'agg',
      bridge_id: 'bridge',
      from_chain_id: 'eth',
      from_token_id: 'eth',
      from_token_amount: 1,
      to_chain_id: 'arb',
      to_token_id: 'eth',
      to_token_amount: 1,
      tx_id: '0xhash',
      tx,
      rabby_fee: 0,
      tag: 'meme_coin',
    });

    expect(post).toHaveBeenNthCalledWith(
      1,
      '/v1/wallet/swap_trade',
      expect.objectContaining({ tag: 'convert_dust' })
    );
    expect(post).toHaveBeenNthCalledWith(
      2,
      '/v1/bridge/history',
      expect.objectContaining({ tag: 'meme_coin' })
    );
  });

  it('init', async () => {
    await service.init(MOCK_HF);
    expect(service.ethRpc).toBeDefined();
  });

  it('request: get', async () => {
    const catchFn = jest.fn();
    const thenFn = jest.fn();

    await service.init(MOCK_HF);

    service.getRecommendChains('0x', 'origin').then(thenFn).catch(catchFn);

    expect(mockAxios.get).toHaveBeenCalledWith('/v1/wallet/recommend_chains', {
      params: {
        origin: 'origin',
        user_addr: '0x',
      },
    });

    const req = (await mockAxios.lastReqGet()) as any;
    expect(req.headers).toMatchObject({
      'x-api-nonce': expect.any(String),
      'x-api-sign': expect.any(String),
      'x-api-ts': expect.any(String),
      'x-api-ver': expect.any(String),
    });
  });

  it('request: post', async () => {
    const catchFn = jest.fn();
    const thenFn = jest.fn();

    await service.init(MOCK_HF);

    service
      .ethRpc('1', {
        origin: 'https://google.com',
        method: 'call',
        params: [],
      })
      .then(thenFn)
      .catch(catchFn);

    expect(mockAxios.post).toHaveBeenCalledWith(
      '/v1/wallet/eth_rpc?origin=https://google.com&method=call',
      {
        chain_id: '1',
        method: 'call',
        params: [],
      }
    );

    const req = (await mockAxios.lastReqGet()) as any;
    expect(req.headers).toMatchObject({
      'x-api-nonce': expect.any(String),
      'x-api-sign': expect.any(String),
      'x-api-ts': expect.any(String),
      'x-api-ver': expect.any(String),
    });
  });

  it('client feedback APIs', async () => {
    const catchFn = jest.fn();

    await service.init(MOCK_HF);

    const messageData = {
      device_id: 'dev-123',
      content: 'transfer failed',
      image_url_list: ['https://static.debank.com/image/feedback/a.png'],
      extra: {
        version: '1.0.0',
      },
    };
    service.postClientFeedbackMessage(messageData).catch(catchFn);
    service
      .getClientFeedbackMessages({
        device_id: 'dev-123',
        start: 0,
        limit: 20,
      })
      .catch(catchFn);
    service.getClientFeedbackUnread({ device_id: 'dev-123' }).catch(catchFn);

    const file = new Blob(['image'], { type: 'image/png' });
    const formData = new FormData();
    formData.append('file', file, 'feedback.png');
    service.uploadClientFeedback(formData).catch(catchFn);
    service.uploadClientFeedback(formData, true).catch(catchFn);

    expect(mockAxios.post).toHaveBeenNthCalledWith(
      1,
      '/v1/client_feedback/message',
      messageData
    );
    expect(mockAxios.get).toHaveBeenNthCalledWith(
      1,
      '/v1/client_feedback/messages',
      {
        params: {
          device_id: 'dev-123',
          start: 0,
          limit: 20,
        },
      }
    );
    expect(mockAxios.get).toHaveBeenNthCalledWith(
      2,
      '/v1/client_feedback/unread',
      {
        params: {
          device_id: 'dev-123',
        },
      }
    );

    const uploadCall = (mockAxios.post as jest.Mock).mock.calls[1];
    expect(uploadCall).toEqual(['/v1/client_feedback/upload', formData]);

    const rnUploadCall = (mockAxios.post as jest.Mock).mock.calls[2];
    expect(rnUploadCall[0]).toBe('/v1/client_feedback/upload');
    expect(rnUploadCall[1]).toBe(formData);
    expect(rnUploadCall[2]).toMatchObject({
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      transformRequest: expect.any(Function),
    });
    expect(rnUploadCall[2].transformRequest('data')).toBe('data');
  });

  it('Safe Queue Service APIs', async () => {
    const SAFE = '0x5aFE3855358E112B5647B952709E6165e1c1eEEe';
    const SAFE_TX_HASH = `0x${'cd'.repeat(32)}`;
    const MESSAGE_HASH = `0x${'ab'.repeat(32)}`;
    const get = jest.fn().mockResolvedValue({ data: 'get-result' });
    const post = jest.fn().mockResolvedValue({ data: 'post-result' });
    service.request = { get, post } as any;

    await expect(
      service.getSafeQueuePendingTransactions({
        safeAddress: SAFE,
        chainIds: ['1', 137],
        limit: 100,
      })
    ).resolves.toBe('get-result');
    expect(get).toHaveBeenLastCalledWith(
      '/v2/safe-tx-service/api/v1/multisig-transactions/queue',
      { params: { safes: `${SAFE}:1:137`, limit: 100, offset: undefined } }
    );

    const transaction = {
      chainId: 1,
      safe: SAFE,
      to: SAFE,
      value: '1000000000000000000000',
      data: null,
      operation: 0,
      safeTxGas: '0',
      baseGas: '0',
      gasPrice: '0',
      gasToken: null,
      refundReceiver: null,
      nonce: '7',
      signatures: ['0x01'],
    };
    await expect(
      service.proposeSafeQueueTransaction({ data: transaction })
    ).resolves.toBe('post-result');
    expect(post).toHaveBeenLastCalledWith(
      '/v2/safe-tx-service/api/v1/multisig-transactions',
      transaction
    );

    await service.addSafeQueueTransactionSignatures({
      safeTxHash: SAFE_TX_HASH,
      signatures: ['0x02'],
    });
    expect(post).toHaveBeenLastCalledWith(
      `/v2/safe-tx-service/api/v1/multisig-transactions/${SAFE_TX_HASH}/signatures`,
      { signatures: ['0x02'] }
    );

    await service.getSafeQueueMessages({ safeAddress: SAFE, chainId: '10' });
    expect(get).toHaveBeenLastCalledWith(
      `/v2/safe-tx-service/api/v1/safes/${SAFE}/messages`,
      { params: { chainId: '10', limit: undefined, offset: undefined } }
    );

    const message = { chainId: 10, message: 'hello', signatures: ['0x03'] };
    await service.addSafeQueueMessage({ safeAddress: SAFE, data: message });
    expect(post).toHaveBeenLastCalledWith(
      `/v2/safe-tx-service/api/v1/safes/${SAFE}/messages`,
      message
    );

    await service.getSafeQueueMessage({ messageHash: MESSAGE_HASH });
    expect(get).toHaveBeenLastCalledWith(
      `/v2/safe-tx-service/api/v1/messages/${MESSAGE_HASH}`
    );

    await service.addSafeQueueMessageSignatures({
      messageHash: MESSAGE_HASH,
      signatures: ['0x04'],
    });
    expect(post).toHaveBeenLastCalledWith(
      `/v2/safe-tx-service/api/v1/messages/${MESSAGE_HASH}/signatures`,
      { signatures: ['0x04'] }
    );
  });

  it('staking APIs', async () => {
    const catchFn = jest.fn();

    await service.init(MOCK_HF);

    service
      .getStakingPoolList({
        q: 'eth',
        chain_id: 'eth',
        protocol_id: 'lido',
        user_addr: '0x',
        holding_only: true,
        start: 0,
        limit: 20,
        order_by: 'tvl',
        order: 'desc',
      })
      .catch(catchFn);
    service.getStakingFilterList({ user_addr: '0x' }).catch(catchFn);
    service
      .getStakingPool({ pool_id: 'eth_lido', user_addr: '0x' })
      .catch(catchFn);
    service
      .getStakingPoolCurve({ pool_id: 'eth_lido', metric: 'apr' })
      .catch(catchFn);

    expect(mockAxios.get).toHaveBeenNthCalledWith(1, '/v1/staking/pool_list', {
      params: {
        q: 'eth',
        chain_id: 'eth',
        protocol_id: 'lido',
        user_addr: '0x',
        holding_only: true,
        start: 0,
        limit: 20,
        order_by: 'tvl',
        order: 'desc',
      },
    });
    expect(mockAxios.get).toHaveBeenNthCalledWith(
      2,
      '/v1/staking/filter_list',
      {
        params: {
          user_addr: '0x',
        },
      }
    );
    expect(mockAxios.get).toHaveBeenNthCalledWith(3, '/v1/staking/pool', {
      params: {
        pool_id: 'eth_lido',
        user_addr: '0x',
      },
    });
    expect(mockAxios.get).toHaveBeenNthCalledWith(4, '/v1/staking/pool_curve', {
      params: {
        pool_id: 'eth_lido',
        metric: 'apr',
      },
    });
  });
});

describe('utils', () => {
  it('SIGN_HDS', () => {
    expect(SIGN_HDS).toEqual([
      'x-api-ts',
      'x-api-nonce',
      'x-api-ver',
      'x-api-sign',
    ]);
  });

  it('genSignParams:GET', () => {
    expect(
      genSignParams({
        method: 'get',
        url: 'https://api.rabby.io/v1/wallet/recommend_chains?origin=https%3A%2F%2Fgoogle.com&user_addr=0x',
      })
    ).toEqual({
      method: 'GET',
      url: 'https://api.rabby.io/v1/wallet/recommend_chains',
      params: {
        origin: 'https://google.com',
        user_addr: '0x',
      },
    });
  });

  it('genSignParams:POST', () => {
    expect(
      genSignParams({
        method: 'post',
        url: 'https://api.rabby.io/v1/wallet/eth_rpc?origin=https%3A%2F%2Fgoogle.com&method=call',
        data: {
          chain_id: '1',
          method: 'call',
          params: [],
        },
      })
    ).toEqual({
      method: 'POST',
      url: 'https://api.rabby.io/v1/wallet/eth_rpc',
      params: {
        origin: 'https://google.com',
        method: 'call',
      },
    });
  });
});
