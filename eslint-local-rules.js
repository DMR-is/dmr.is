'use strict'
const kennitala = require('kennitala')
const fakeNationalIdPrefixes = ['010130', /(\d+)\1{6,}/]

module.exports = {
  'require-reduce-defaults': {
    meta: {
      type: 'problem',
      docs: {
        description: 'require a default value when using .reduce()',
        category: 'Possible Errors',
        recommended: true,
      },
      schema: [],
    },
    create: function (context) {
      return {
        "CallExpression[arguments.length=1] > MemberExpression.callee > Identifier.property[name='reduce']":
          (node) => {
            context.report({
              node,
              message: 'Provide initialValue to .reduce().',
            })
          },
      }
    },
  },
  'disallow-kennitalas': {
    meta: {
      docs: {
        description: 'disallow kennitalas',
        category: 'Possible Errors',
        recommended: true,
      },
      schema: [],
    },
    create: function (context) {
      function checkKennitala(value, node) {
        if (
          kennitala.isValid(value) &&
          !fakeNationalIdPrefixes.some(
            (nID) => new String(value).search(nID) >= 0,
          )
        ) {
          context.report({
            node: node,
            message: `Found valid SSN: ${value}`,
          })
        }
      }
      return {
        Literal(node) {
          const { value } = node
          checkKennitala(value, node)
        },
        TemplateElement(node) {
          if (!node.value) return
          const value = node.value.cooked
          checkKennitala(value, node)
        },
      }
    },
  },
  'no-async-module-init': {
    meta: {
      type: 'problem',
      docs: {
        description: 'disallow async module initialisation',
        category: 'Possible Errors',
        recommended: true,
      },
      messages: {
        noAsyncRegister:
          'Disallowing static async {{ name }} function in modules to prevent unexpected startup failures or timeouts.',
        noAsyncProviderFactory:
          'Disallowing async useFactory in module providers to prevent unexpected startup failures or timeouts.',
        noReturnPromiseDynamicModule:
          'Disallowing static async functions with returnType Promise<DynamicModule> in modules to prevent unexpected startup failures or timeouts.',
      },
    },
    schema: [],
    create: function (context) {
      const nameSymbols = [
        'register',
        'forRoot',
        'forRootAsync',
        'forFeature',
        'forFeatureAsync',
      ]

      const rules = {
        ...nameSymbols.reduce((rules, name) => {
          return {
            ...rules,
            [`MethodDefinition[static=true][key.name='${name}'][value.async=true]`]:
              (node) => {
                context.report({
                  node,
                  messageId: 'noAsyncRegister',
                  data: {
                    name,
                  },
                })
              },
          }
        }, {}),
        "MethodDefinition[static=true] TSTypeReference[typeName.name='Promise'] TSTypeReference[typeName.name='DynamicModule']":
          (node) => {
            context.report({
              node,
              messageId: 'noReturnPromiseDynamicModule',
            })
          },
        "Property[key.name='useFactory'][value.async=true]": (node) => {
          context.report({
            node,
            messageId: 'noAsyncProviderFactory',
          })
        },
      }

      return rules
    },
  },
  /**
   * This rule is used to enforce the use of CacheField decorator or explicit cache control on all fields that resolve
   * to an object. Otherwise, these fields may disable caching for the whole response:
   *
   * https://www.apollographql.com/docs/apollo-server/performance/caching/#calculating-cache-behavior
   *
   * This is mainly relevant for the CMS domain, where we use persistent cached GET queries and Apollo response caching.
   *
   * Generally, each root resolver should specify a maxAge based on the frequency of updates to the underlying data.
   * Field resolvers which fetch data can configure their own maxAge. All other non-scalar fields should configure
   * `@CacheControl(inheritFromParent: true)`, which `@CacheField` does automatically.
   */
  'require-cache-control': {
    meta: {
      type: 'problem',
      hasSuggestions: true,
      docs: {
        description: 'require cache control for graphql field',
        category: 'Possible Errors',
        recommended: true,
      },
      messages: {
        noCacheControl:
          'Fields resolving as objects should configure cache control to not break caching-logic in Apollo.',
      },
    },
    schema: [],
    create: function (context) {
      const scalarTypes = [
        'ID',
        'String',
        'Boolean',
        'Int',
        'Float',
        'Number',
        'Date',
      ]
      let hasImport = false
      let lastImport = null
      return {
        ImportDeclaration: (node) => {
          lastImport = node
        },
        'ImportDeclaration ImportSpecifier[local.name=CacheField]': (node) => {
          hasImport = true
          lastImport = node
        },
        'PropertyDefinition > Decorator > CallExpression[callee.name=Field] > ArrowFunctionExpression.arguments:first-child > .body':
          (node) => {
            const identifierName =
              node.type === 'Identifier'
                ? node.name
                : node.type === 'ArrayExpression' &&
                    node.elements[0].type === 'Identifier'
                  ? node.elements[0].name
                  : null

            const isScalarType =
              identifierName === null ||
              scalarTypes.includes(identifierName) ||
              identifierName.match(/json/i)
            const callExpressionNode = node.parent.parent
            const propertyNode = callExpressionNode.parent.parent
            const hasCacheControl = propertyNode.decorators.find(
              (decorator) =>
                decorator.expression?.callee?.name === 'CacheControl',
            )
            if (isScalarType || hasCacheControl) {
              return
            }

            context.report({
              node: callExpressionNode,
              messageId: 'noCacheControl',
              suggest: [
                {
                  desc: 'Use @CacheField() instead.',
                  fix: (fixer) => {
                    const fixes = [
                      fixer.replaceText(
                        callExpressionNode.callee,
                        'CacheField',
                      ),
                    ]
                    if (!hasImport) {
                      const newImport =
                        "import { CacheField } from '@island.is/nest/graphql';"
                      if (lastImport) {
                        // insert after the last import decl
                        fixes.push(
                          fixer.insertTextAfter(lastImport, `\n${newImport}`),
                        )
                      } else {
                        // insert at the start of the file
                        fixes.push(
                          fixer.insertTextAfterRange([0, 0], `${newImport}\n`),
                        )
                      }
                    }
                    return fixes
                  },
                },
              ],
            })
          },
      }
    },
  },
  /**
   * This rule enforces that NestJS controllers in the Legal Gazette API have proper
   * authentication and authorization decorators:
   *
   * Standard Controllers (user-facing):
   * - @ApiBearerAuth() for Swagger documentation
   * - @UseGuards(TokenJwtAuthGuard, AuthorizationGuard) for authentication
   * - Either @AdminAccess() or a scope decorator (@ApplicationWebScopes(), @PublicWebScopes(), etc.)
   *
   * Machine Client Controllers (external system integrations):
   * - @ApiBearerAuth() for Swagger documentation
   * - @UseGuards(TokenJwtAuthGuard, MachineClientGuard) for authentication
   * - No @AdminAccess() or scope decorators needed
   *
   * Public Controllers (no auth required):
   * - Use @PublicController() decorator to bypass all auth checks
   *
   * Abstract/Base Controllers (no HTTP method decorators):
   * - Automatically skipped - these are meant to be extended by other controllers
   * - Child controllers must have proper guards and decorators
   *
   * Note: Cannot mix AuthorizationGuard with MachineClientGuard
   *
   * This ensures all endpoints are properly secured and documented.
   */
  'require-controller-auth-decorators': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'require authentication and authorization decorators on NestJS controllers',
        category: 'Security',
        recommended: true,
      },
      messages: {
        missingApiBearerAuth:
          'Controller is missing @ApiBearerAuth() decorator for Swagger documentation.',
        missingUseGuards:
          'Controller is missing @UseGuards() decorator. Use either @UseGuards(TokenJwtAuthGuard, AuthorizationGuard) for user-facing endpoints or @UseGuards(TokenJwtAuthGuard, MachineClientGuard) for external systems.',
        missingAuthorizationDecorator:
          'Controller or method is missing authorization decorator. Use @AdminAccess() or a scope decorator (@ApplicationWebScopes(), @PublicWebScopes(), @PublicOrApplicationWebScopes()).',
        missingTokenJwtAuthGuard: '@UseGuards() is missing TokenJwtAuthGuard.',
        missingSecondGuard:
          '@UseGuards() is missing a second guard. Use AuthorizationGuard (for user-facing) or MachineClientGuard (for external systems).',
        mixedGuards:
          'Cannot mix AuthorizationGuard with MachineClientGuard. Use one or the other.',
        unnecessaryAuthDecorator:
          '@AdminAccess() and scope decorators (@ApplicationWebScopes, @PublicWebScopes, etc.) should only be used with AuthorizationGuard. Remove these decorators when using MachineClientGuard.',
        rawScopesDecorator:
          'Use a named scope decorator (@ApplicationWebScopes(), @PublicWebScopes(), @PublicOrApplicationWebScopes()) instead of @Scopes(...) on a controller.',
      },
      schema: [],
    },
    create: function (context) {
      const scopeDecorators = [
        'ApplicationWebScopes',
        'PublicWebScopes',
        'PublicOrApplicationWebScopes',
      ]
      const authDecorators = ['AdminAccess', ...scopeDecorators]
      // The class-level check below reports the first @UseGuards() of a
      // controller itself; the Decorator visitor skips the ones it reported.
      const reportedGuardDecorators = new Set()

      function hasDecorator(decorators, name) {
        if (!decorators) return false
        return decorators.some((decorator) => {
          const expr = decorator.expression
          // Handle @DecoratorName() - CallExpression
          if (expr?.type === 'CallExpression' && expr.callee?.name === name) {
            return true
          }
          // Handle @DecoratorName - Identifier (no parentheses)
          if (expr?.type === 'Identifier' && expr.name === name) {
            return true
          }
          return false
        })
      }

      function getGuardInfo(decorators) {
        if (!decorators)
          return {
            hasUseGuards: false,
            hasTokenJwt: false,
            hasAuthGuard: false,
            hasMachineClient: false,
          }

        for (const decorator of decorators) {
          const expr = decorator.expression
          if (
            expr?.type === 'CallExpression' &&
            expr.callee?.name === 'UseGuards'
          ) {
            const args = expr.arguments || []
            const guardNames = args
              .filter((arg) => arg.type === 'Identifier')
              .map((arg) => arg.name)

            return {
              decorator,
              hasUseGuards: true,
              hasTokenJwt: guardNames.includes('TokenJwtAuthGuard'),
              hasAuthGuard: guardNames.includes('AuthorizationGuard'),
              hasMachineClient: guardNames.includes('MachineClientGuard'),
            }
          }
        }
        return {
          hasUseGuards: false,
          hasTokenJwt: false,
          hasAuthGuard: false,
          hasMachineClient: false,
        }
      }

      function hasAnyAuthDecorator(decorators) {
        if (!decorators) return false
        return authDecorators.some((name) => hasDecorator(decorators, name))
      }

      // Check if a class has any HTTP method decorators (Get, Post, Put, Delete, Patch)
      function hasAnyHttpMethodDecorators(classBody) {
        const httpDecorators = ['Get', 'Post', 'Put', 'Delete', 'Patch']
        const methods = classBody?.body || []

        return methods.some((member) => {
          if (member.type !== 'MethodDefinition') return false
          return httpDecorators.some((name) =>
            hasDecorator(member.decorators, name),
          )
        })
      }

      return {
        // Check class-level decorators on @Controller classes
        ClassDeclaration: (node) => {
          const decorators = node.decorators
          if (!decorators) return

          // Check if this is a @Controller class
          const isController = hasDecorator(decorators, 'Controller')
          if (!isController) return

          // Check for @PublicController() - bypasses all auth checks
          const isPublicController = hasDecorator(
            decorators,
            'PublicController',
          )
          if (isPublicController) return

          // Check if this is an abstract/base controller (no HTTP method decorators)
          // These controllers are meant to be extended and don't need guards/auth decorators
          const hasHttpMethods = hasAnyHttpMethodDecorators(node.body)
          if (!hasHttpMethods) return

          // Check for @ApiBearerAuth()
          if (!hasDecorator(decorators, 'ApiBearerAuth')) {
            context.report({
              node,
              messageId: 'missingApiBearerAuth',
            })
          }

          // Check for @UseGuards with appropriate guards
          const guards = getGuardInfo(decorators)

          if (!guards.hasUseGuards) {
            context.report({
              node,
              messageId: 'missingUseGuards',
            })
            return // Can't check further without UseGuards
          }

          // Must have TokenJwtAuthGuard
          if (!guards.hasTokenJwt) {
            context.report({
              node,
              messageId: 'missingTokenJwtAuthGuard',
            })
          }

          // Cannot mix AuthorizationGuard with MachineClientGuard
          if (guards.hasAuthGuard && guards.hasMachineClient) {
            context.report({
              node,
              messageId: 'mixedGuards',
            })
            return
          }

          // Must have either AuthorizationGuard or MachineClientGuard
          if (!guards.hasAuthGuard && !guards.hasMachineClient) {
            reportedGuardDecorators.add(guards.decorator)
            context.report({
              node,
              messageId: 'missingSecondGuard',
            })
            return
          }

          // If using MachineClientGuard, no need for auth decorators
          if (guards.hasMachineClient) {
            // Check that auth decorators are NOT used with these guards
            const hasClassAuth = hasAnyAuthDecorator(decorators)
            if (hasClassAuth) {
              context.report({
                node,
                messageId: 'unnecessaryAuthDecorator',
              })
            }

            // Also check methods for unnecessary auth decorators
            const classBody = node.body?.body || []
            const methods = classBody.filter(
              (member) =>
                member.type === 'MethodDefinition' &&
                member.kind === 'method' &&
                !member.static,
            )

            methods.forEach((method) => {
              if (hasAnyAuthDecorator(method.decorators)) {
                context.report({
                  node: method,
                  messageId: 'unnecessaryAuthDecorator',
                })
              }
            })

            return // These guards handle auth differently
          }

          // If using AuthorizationGuard, check for authorization decorator
          const hasClassAuth = hasAnyAuthDecorator(decorators)

          // If no class-level auth, check each method
          if (!hasClassAuth) {
            const classBody = node.body?.body || []
            const methods = classBody.filter(
              (member) =>
                member.type === 'MethodDefinition' &&
                member.kind === 'method' &&
                !member.static,
            )

            // Check if ALL methods have auth decorators
            const methodsWithoutAuth = methods.filter(
              (method) => !hasAnyAuthDecorator(method.decorators),
            )

            if (methodsWithoutAuth.length > 0) {
              // Report on the class if no class-level auth and some methods missing auth
              context.report({
                node,
                messageId: 'missingAuthorizationDecorator',
              })
            }
          }
        },

        // Every @UseGuards() that authenticates with TokenJwtAuthGuard must
        // also authorize, wherever it sits: a method, a second class-level
        // @UseGuards(), or a class the controller check above skips.
        // A raw @Scopes(...) on a controller bypasses the named scope
        // decorators this rule recognises.
        Decorator: (node) => {
          const expr = node.expression
          if (expr?.type !== 'CallExpression') return

          if (expr.callee?.name === 'UseGuards') {
            if (reportedGuardDecorators.has(node)) return
            const guardNames = (expr.arguments || [])
              .filter((arg) => arg.type === 'Identifier')
              .map((arg) => arg.name)
            if (
              guardNames.includes('TokenJwtAuthGuard') &&
              !guardNames.includes('AuthorizationGuard') &&
              !guardNames.includes('MachineClientGuard')
            ) {
              context.report({ node, messageId: 'missingSecondGuard' })
            }
            return
          }

          if (expr.callee?.name === 'Scopes') {
            const classNode =
              node.parent?.type === 'MethodDefinition'
                ? node.parent.parent?.parent
                : node.parent
            if (hasDecorator(classNode?.decorators, 'Controller')) {
              context.report({ node, messageId: 'rawScopesDecorator' })
            }
          }
        },

        // Also check individual methods that override class-level auth
        // (This is informational - methods can have scope decorators that work with class @AdminAccess)
        MethodDefinition: (node) => {
          // Only check if parent is a controller class
          const parent = node.parent?.parent
          if (!parent?.decorators) return

          const isController = hasDecorator(parent.decorators, 'Controller')
          if (!isController) return

          // Check if method has HTTP decorator (Get, Post, Put, Delete, Patch)
          const httpDecorators = ['Get', 'Post', 'Put', 'Delete', 'Patch']
          const isHttpMethod = httpDecorators.some((name) =>
            hasDecorator(node.decorators, name),
          )
          if (!isHttpMethod) return

          // If class has @AdminAccess and method has scope decorator, that's valid (OR logic)
          // If class has no auth and method has no auth, error was already reported on class
          // No additional method-level reporting needed for basic enforcement
        },
      }
    },
  },
  'disallow-common-typos': {
    meta: {
      type: 'problem',
      docs: {
        description: 'disallow common typos in string literals',
        category: 'Possible Errors',
        recommended: true,
      },
      messages: {
        typoFound: 'Did you mean "{{correct}}"? Found "{{incorrect}}".',
      },
      schema: [],
    },
    create: function (context) {
      // Map of incorrect -> correct spellings
      const typos = {
        logbirtingarblad: 'logbirtingablad',
        logbirtingarblað: 'logbirtingablað',
      }

      function checkForTypos(value, node) {
        if (typeof value !== 'string') return

        const lowerValue = value.toLowerCase()

        for (const [incorrect, correct] of Object.entries(typos)) {
          if (lowerValue.includes(incorrect.toLowerCase())) {
            context.report({
              node,
              messageId: 'typoFound',
              data: {
                incorrect,
                correct,
              },
            })
          }
        }
      }

      return {
        Literal(node) {
          checkForTypos(node.value, node)
        },
        TemplateElement(node) {
          if (node.value?.cooked) {
            checkForTypos(node.value.cooked, node)
          }
        },
      }
    },
  },
  /**
   * This rule enforces that services using @Cacheable or @CacheEvictTopics decorators
   * have the required cache manager injection and imports:
   *
   * Required imports:
   * - import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager'
   *
   * Required constructor parameter:
   * - @Inject(CACHE_MANAGER) private readonly cacheManager: Cache
   *
   * This ensures that the cache manager is properly initialized and available
   * for the decorators to use.
   */
  'require-cache-manager-injection': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'require cache manager injection when using caching decorators',
        category: 'Possible Errors',
        recommended: true,
      },
      messages: {
        missingCacheImports:
          "Class uses @Cacheable or @CacheEvictTopics but is missing required imports. Add: import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager'",
        missingCacheManagerInjection:
          'Class uses @Cacheable or @CacheEvictTopics but is missing cache manager injection in constructor. Add: @Inject(CACHE_MANAGER) private readonly cacheManager: Cache',
      },
      schema: [],
    },
    create: function (context) {
      // Track imports at the file level
      let hasCacheImport = false
      let hasCacheManagerImport = false

      function hasDecorator(decorators, name) {
        if (!decorators) return false
        return decorators.some((decorator) => {
          const expr = decorator.expression
          // Handle @DecoratorName() - CallExpression
          if (expr?.type === 'CallExpression' && expr.callee?.name === name) {
            return true
          }
          // Handle @DecoratorName - Identifier (no parentheses)
          if (expr?.type === 'Identifier' && expr.name === name) {
            return true
          }
          return false
        })
      }

      function hasCachingDecorator(node) {
        // Check class decorators
        if (
          hasDecorator(node.decorators, 'Cacheable') ||
          hasDecorator(node.decorators, 'CacheEvictTopics')
        ) {
          return true
        }

        // Check method decorators
        const classBody = node.body?.body || []
        const methods = classBody.filter(
          (member) => member.type === 'MethodDefinition',
        )

        return methods.some(
          (method) =>
            hasDecorator(method.decorators, 'Cacheable') ||
            hasDecorator(method.decorators, 'CacheEvictTopics'),
        )
      }

      function hasInjectCacheManager(node) {
        const classBody = node.body?.body || []
        const constructor = classBody.find(
          (member) =>
            member.type === 'MethodDefinition' && member.kind === 'constructor',
        )

        if (!constructor) return false

        const params = constructor.value?.params || []

        return params.some((param) => {
          // For parameter properties (with modifiers like private, readonly),
          // decorators are on the param itself, not param.parameter
          const decorators = param.decorators || []

          // Looking for parameter with @Inject(CACHE_MANAGER) decorator
          const hasInject = decorators.some((decorator) => {
            const expr = decorator.expression
            if (
              expr?.type === 'CallExpression' &&
              expr.callee?.name === 'Inject'
            ) {
              const args = expr.arguments || []
              return args.some(
                (arg) =>
                  arg.type === 'Identifier' && arg.name === 'CACHE_MANAGER',
              )
            }
            return false
          })

          // For parameter properties, the type annotation is directly on the param
          // For regular parameters, it's also on param.typeAnnotation
          let hasType = false

          // Check direct type annotation
          if (
            param.typeAnnotation?.typeAnnotation?.typeName?.name === 'Cache'
          ) {
            hasType = true
          }

          // Check if param has a parameter property (TSParameterProperty)
          // In that case, the type is on param.parameter.typeAnnotation
          if (param.type === 'TSParameterProperty' && param.parameter) {
            if (
              param.parameter.typeAnnotation?.typeAnnotation?.typeName?.name ===
              'Cache'
            ) {
              hasType = true
            }
          }

          return hasInject && hasType
        })
      }

      return {
        // Track imports
        ImportDeclaration: (node) => {
          if (node.source.value === '@nestjs/cache-manager') {
            const specifiers = node.specifiers || []
            specifiers.forEach((spec) => {
              if (spec.type === 'ImportSpecifier') {
                if (spec.imported.name === 'Cache') {
                  hasCacheImport = true
                }
                if (spec.imported.name === 'CACHE_MANAGER') {
                  hasCacheManagerImport = true
                }
              }
            })
          }
        },

        // Check class-level usage
        ClassDeclaration: (node) => {
          const decorators = node.decorators
          if (!decorators) return

          // Check if class uses caching decorators
          if (!hasCachingDecorator(node)) return

          // Check for required imports
          if (!hasCacheImport || !hasCacheManagerImport) {
            context.report({
              node,
              messageId: 'missingCacheImports',
            })
          }

          // Check for cache manager injection in constructor
          if (!hasInjectCacheManager(node)) {
            context.report({
              node,
              messageId: 'missingCacheManagerInjection',
            })
          }
        },
      }
    },
  },
  /**
   * The Legal Gazette webs merge their tRPC routers flat with mergeRouters,
   * so every procedure is called as trpc.<procedure>. Nesting a router inside
   * router({ ... }) would add a path segment to every call site. Only a value
   * that names a router (an identifier ending in Router, or an inline
   * router()/mergeRouters() call) is reported, so procedures assigned from a
   * variable stay allowed.
   */
  'no-nested-trpc-routers': {
    meta: {
      type: 'suggestion',
      docs: {
        description:
          'merge tRPC routers flat with mergeRouters instead of nesting them',
        category: 'Best Practices',
        recommended: false,
      },
      messages: {
        nestedRouter:
          'Merge tRPC routers flat with mergeRouters(...) instead of nesting one inside router({ ... }).',
      },
      schema: [],
    },
    create: function (context) {
      const report = (node) =>
        context.report({ node, messageId: 'nestedRouter' })
      const routerProperty =
        'CallExpression:matches([callee.name="router"], [callee.property.name="router"]) > ObjectExpression > Property'
      return {
        [`${routerProperty} > Identifier.value[name=/Router$/]`]: report,
        [`${routerProperty} > CallExpression.value:matches([callee.name=/^(router|mergeRouters)$/], [callee.property.name=/^(router|mergeRouters)$/])`]:
          report,
      }
    },
  },
}
