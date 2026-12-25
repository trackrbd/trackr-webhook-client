___INFO___

{
  "type": "CLIENT",
  "id": "cvt_temp_public_id",
  "version": 1,
  "securityGroups": [],
  "displayName": "Trackr Webhook Client",
  "brand": {
    "id": "trackr_bd",
    "displayName": "Trackr BD"
  },
  "description": "Receives WooCommerce orders and refunds from the Trackr BD WordPress plugin (POST /trackr/wp) and runs the container with one event: purchase or refund, with user data and the Meta cookies for your tags.",
  "containerContexts": [
    "SERVER"
  ]
}


___TEMPLATE_PARAMETERS___

[
  {
    "type": "TEXT",
    "name": "path",
    "displayName": "Request path",
    "simpleValueType": true,
    "defaultValue": "/trackr/wp",
    "help": "The path the Trackr BD plugin posts orders to. Keep the default unless you changed it in the plugin.",
    "valueValidators": [
      {
        "type": "NON_EMPTY"
      },
      {
        "type": "REGEX",
        "args": [
          "^/.*"
        ]
      }
    ]
  }
]


___SANDBOXED_JS_FOR_SERVER___

const claimRequest = require('claimRequest');
const getRequestPath = require('getRequestPath');
const getRequestMethod = require('getRequestMethod');
const getRequestBody = require('getRequestBody');
const getType = require('getType');
const JSON = require('JSON');
const runContainer = require('runContainer');
const returnResponse = require('returnResponse');
const setResponseBody = require('setResponseBody');
const setResponseHeader = require('setResponseHeader');
const setResponseStatus = require('setResponseStatus');

const path = data.path || '/trackr/wp';

if (getRequestMethod() !== 'POST' || getRequestPath() !== path) {
  return;
}

claimRequest();

// The plugin's event names; the order webhooks are all purchases to the tags.
const EVENT_NAMES = {
  purchase: 'purchase',
  order_paid: 'purchase',
  order_completed: 'purchase',
  refund: 'refund'
};

function respond(status, body) {
  setResponseStatus(status);
  setResponseHeader('content-type', 'application/json');
  setResponseBody(body);
  returnResponse();
}

function isObject(value) {
  return getType(value) === 'object';
}

function first(obj, keys) {
  for (let i = 0; i < keys.length; i++) {
    const value = obj[keys[i]];
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return undefined;
}

const body = JSON.parse(getRequestBody() || '');

if (!isObject(body) || getType(body.event) !== 'string' || body.event === '') {
  respond(400, '{"ok":false,"error":"invalid_body"}');
  return;
}

const ecommerce = isObject(body.ecommerce) ? body.ecommerce : {};
const user = isObject(body.user_data) ? body.user_data : {};
const cookies = isObject(body.cookies) ? body.cookies : {};

const event = {
  event_name: EVENT_NAMES[body.event] || body.event,
  trackr_wp_event: body.event,
  event_id: body.event_id,
  transaction_id: ecommerce.transaction_id,
  value: ecommerce.value,
  currency: ecommerce.currency,
  tax: ecommerce.tax,
  shipping: ecommerce.shipping,
  coupon: ecommerce.coupon,
  items: ecommerce.items,
  user_data: {
    email_address: first(user, ['billing_email', 'email']),
    phone_number: first(user, ['billing_phone', 'phone', 'shipping_phone']),
    address: {
      first_name: first(user, ['billing_first_name', 'first_name']),
      last_name: first(user, ['billing_last_name', 'last_name']),
      city: first(user, ['billing_city', 'city']),
      postal_code: first(user, ['billing_postcode', 'postcode']),
      country: first(user, ['billing_country', 'country'])
    }
  },
  'x-fb-ck-fbp': cookies._fbp,
  'x-fb-ck-fbc': cookies._fbc,
  ip_override: body.ip,
  user_agent: body.user_agent,
  client_id: body.client_id,
  page_location: body.page_location
};

runContainer(event, function () {
  respond(200, '{"ok":true}');
});


___SERVER_PERMISSIONS___

[
  {
    "instance": {
      "key": {
        "publicId": "read_request",
        "versionId": "1"
      },
      "param": [
        {
          "key": "requestAccess",
          "value": {
            "type": 1,
            "string": "any"
          }
        },
        {
          "key": "headerAccess",
          "value": {
            "type": 1,
            "string": "any"
          }
        },
        {
          "key": "queryParameterAccess",
          "value": {
            "type": 1,
            "string": "any"
          }
        }
      ]
    },
    "clientAnnotations": {
      "isEditedByUser": true
    },
    "isRequired": true
  },
  {
    "instance": {
      "key": {
        "publicId": "access_response",
        "versionId": "1"
      },
      "param": [
        {
          "key": "writeResponseAccess",
          "value": {
            "type": 1,
            "string": "any"
          }
        },
        {
          "key": "writeHeaderAccess",
          "value": {
            "type": 1,
            "string": "any"
          }
        }
      ]
    },
    "clientAnnotations": {
      "isEditedByUser": true
    },
    "isRequired": true
  },
  {
    "instance": {
      "key": {
        "publicId": "return_response",
        "versionId": "1"
      },
      "param": []
    },
    "isRequired": true
  },
  {
    "instance": {
      "key": {
        "publicId": "run_container",
        "versionId": "1"
      },
      "param": []
    },
    "isRequired": true
  }
]


___TESTS___

scenarios:
- name: Claims a POST to /trackr/wp and answers ok
  code: |-
    mock('getRequestMethod', 'POST');
    mock('getRequestPath', '/trackr/wp');
    mock('getRequestBody', '{"event":"order_completed","event_id":"purchase_1","ecommerce":{"transaction_id":"1","value":10,"currency":"BDT"}}');
    let ran;
    mock('runContainer', function (event, done) { ran = event; done(); });

    runCode({ path: '/trackr/wp' });

    assertApi('claimRequest').wasCalled();
    assertThat(ran.event_name).isEqualTo('purchase');
    assertThat(ran.transaction_id).isEqualTo('1');
    assertApi('setResponseStatus').wasCalledWith(200);
- name: Leaves other requests alone
  code: |-
    mock('getRequestMethod', 'GET');
    mock('getRequestPath', '/trackr/wp');

    runCode({ path: '/trackr/wp' });

    assertApi('claimRequest').wasNotCalled();
- name: Rejects a body that is not JSON
  code: |-
    mock('getRequestMethod', 'POST');
    mock('getRequestPath', '/trackr/wp');
    mock('getRequestBody', '{not json');

    runCode({ path: '/trackr/wp' });

    assertApi('setResponseStatus').wasCalledWith(400);
    assertApi('runContainer').wasNotCalled();


___NOTES___

Trackr BD – https://trackr.bd/docs/point-gtm-to-domain
