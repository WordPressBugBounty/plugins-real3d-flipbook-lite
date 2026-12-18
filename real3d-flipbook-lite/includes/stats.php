<?php
if (!defined('ABSPATH')) {
	exit;
}

function r3d_stats_table()
{
	global $wpdb;
	return $wpdb->prefix . 'r3d_stats';
}

function r3d_stats_install()
{
	global $wpdb;

	if (get_option('r3d_db_version') !== '1') {
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';

		$table = r3d_stats_table();
		dbDelta("CREATE TABLE $table (
  book_id bigint(20) unsigned NOT NULL,
  day date NOT NULL,
  event varchar(16) NOT NULL,
  page smallint(5) unsigned NOT NULL DEFAULT 0,
  label varchar(100) NOT NULL DEFAULT '',
  hits int(10) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY  (book_id,day,event,page,label),
  KEY day (day)
) " . $wpdb->get_charset_collate() . ";");

		if (!$wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table)))) {
			return;
		}
		update_option('r3d_db_version', '1');
	}

	if (!wp_next_scheduled('r3d_stats_prune')) {
		wp_schedule_event(time() + DAY_IN_SECONDS, 'daily', 'r3d_stats_prune');
	}
}

function r3d_stats_add($rows)
{
	global $wpdb;

	if (!$rows) {
		return;
	}

	$table = r3d_stats_table();
	$day = current_time('Y-m-d');
	$suppress = $wpdb->suppress_errors(true);

	$clickBooks = array();
	foreach ($rows as $r) {
		if ('click' === $r[1]) {
			$clickBooks[$r[0]] = $r[0];
		}
	}

	if ($clickBooks) {
		$labels = array();
		$stored = $wpdb->get_results($wpdb->prepare(
			"SELECT book_id, label FROM $table WHERE day = %s AND event = 'click' AND book_id IN (" . implode(',', array_fill(0, count($clickBooks), '%d')) . ')',
			array_merge(array($day), array_values($clickBooks))
		));
		foreach ((array) $stored as $s) {
			$labels[(int) $s->book_id][$s->label] = true;
		}
		foreach ($rows as $i => $r) {
			if ('click' !== $r[1] || isset($labels[$r[0]][$r[3]])) {
				continue;
			}
			if (isset($labels[$r[0]]) && count($labels[$r[0]]) >= 50) {
				$rows[$i][3] = '';
			} else {
				$labels[$r[0]][$r[3]] = true;
			}
		}
	}

	$counts = array();
	foreach ($rows as $r) {
		$key = $r[0] . '|' . $r[1] . '|' . $r[2] . '|' . $r[3];
		if (isset($counts[$key])) {
			$counts[$key][5]++;
		} else {
			$counts[$key] = array($r[0], $day, $r[1], $r[2], $r[3], 1);
		}
	}

	$args = array();
	foreach ($counts as $c) {
		$args = array_merge($args, $c);
	}

	$wpdb->query($wpdb->prepare(
		"INSERT INTO $table (book_id, day, event, page, label, hits) VALUES " . implode(',', array_fill(0, count($counts), '(%d, %s, %s, %d, %s, %d)')) . ' ON DUPLICATE KEY UPDATE hits = hits + VALUES(hits)',
		$args
	));

	$wpdb->suppress_errors($suppress);
}

function r3d_stats_ajax()
{
	$global = get_option('real3dflipbook_global');
	$agent = isset($_SERVER['HTTP_USER_AGENT']) ? strtolower(sanitize_text_field(wp_unslash($_SERVER['HTTP_USER_AGENT']))) : '';
	$data = isset($_POST['d']) && is_string($_POST['d']) ? wp_unslash($_POST['d']) : '';
	$entries = strlen($data) <= 20000 ? json_decode($data, true) : null;

	if (
		(is_array($global) && isset($global['collectStats']) && 'false' === $global['collectStats'])
		|| '' === $agent
		|| preg_match('/bot|crawl|spider|headless/', $agent)
		|| !is_array($entries)
		|| count($entries) > 100
	) {
		wp_die('', '', array('response' => 204));
	}

	$events = array('open', 'page', 'download', 'print', 'click', 'share', 'video', 'audio');
	$books = array();
	$rows = array();

	foreach ($entries as $e) {
		if (!is_array($e) || !isset($e[0], $e[1]) || !is_scalar($e[0]) || !in_array($e[1], $events, true)) {
			continue;
		}

		$id = (int) $e[0];
		if (!isset($books[$id])) {
			if (count($books) === 10) {
				continue;
			}
			$book = $id > 0 ? get_option('real3dflipbook_' . $id) : false;
			$books[$id] = is_array($book) && !r3d_stats_is_editor($book) ? $book : false;
		}
		if (!$books[$id]) {
			continue;
		}

		$page = 0;
		if ('page' === $e[1]) {
			$page = isset($e[2]) && is_numeric($e[2]) ? (int) $e[2] : 0;
			$pages = isset($books[$id]['pages']) && is_array($books[$id]['pages']) ? count($books[$id]['pages']) : 0;
			$max = $pages ? min(2000, $pages * 2 + 2) : 2000;
			if ($page < 1 || $page > $max) {
				continue;
			}
		}

		$label = '';
		if ('click' === $e[1] && isset($e[3]) && is_string($e[3])) {
			$label = mb_substr(preg_replace('/[\x00-\x1F\x7F]/', '', wp_check_invalid_utf8($e[3])), 0, 100);
		}

		$rows[] = array($id, $e[1], $page, $label);
	}

	r3d_stats_add($rows);

	wp_die('', '', array('response' => 204));
}

function r3d_stats_is_editor($book)
{
	if (!is_user_logged_in()) {
		return false;
	}

	return empty($book['post_id']) ? current_user_can('edit_posts') : current_user_can('edit_post', (int) $book['post_id']);
}

function r3d_stats_delete_book($post_id)
{
	global $wpdb;

	if ('r3d' !== get_post_type($post_id)) {
		return;
	}

	$id = (int) get_post_meta($post_id, 'flipbook_id', true);
	if ($id > 0) {
		$suppress = $wpdb->suppress_errors(true);
		$wpdb->query($wpdb->prepare('DELETE FROM ' . r3d_stats_table() . ' WHERE book_id = %d', $id));
		$wpdb->suppress_errors($suppress);
	}
}

function r3d_stats_views($id)
{
	global $wpdb, $wp_query;
	static $views = null;

	if (null === $views) {
		$views = array();
		$ids = array();
		foreach ((array) $wp_query->posts as $post) {
			$book = (int) get_post_meta($post->ID, 'flipbook_id', true);
			if ($book > 0) {
				$ids[] = $book;
			}
		}
		if (!$ids && (int) $id > 0) {
			$ids[] = (int) $id;
		}
		if ($ids) {
			$suppress = $wpdb->suppress_errors(true);
			$rows = $wpdb->get_results($wpdb->prepare(
				'SELECT book_id, SUM(hits) AS hits FROM ' . r3d_stats_table() . " WHERE event = 'open' AND day >= %s AND book_id IN (" . implode(',', array_fill(0, count($ids), '%d')) . ') GROUP BY book_id',
				array_merge(array(gmdate('Y-m-d', strtotime(current_time('Y-m-d')) - 29 * DAY_IN_SECONDS)), $ids)
			));
			$wpdb->suppress_errors($suppress);
			foreach ((array) $rows as $r) {
				$views[(int) $r->book_id] = (int) $r->hits;
			}
		}
	}

	return isset($views[(int) $id]) ? $views[(int) $id] : 0;
}

function r3d_stats_reset()
{
	check_ajax_referer('r3d_nonce', 'security');

	if (!current_user_can('manage_options')) {
		wp_die(esc_html__('You do not have permission to perform this action.', 'real3d-flipbook-lite'), 403);
	}

	global $wpdb;

	$suppress = $wpdb->suppress_errors(true);
	$wpdb->query('DELETE FROM ' . r3d_stats_table());
	$wpdb->suppress_errors($suppress);

	wp_die();
}

function r3d_stats_prune()
{
	global $wpdb;

	$suppress = $wpdb->suppress_errors(true);
	$wpdb->query($wpdb->prepare('DELETE FROM ' . r3d_stats_table() . ' WHERE day < %s', gmdate('Y-m-d', time() - 400 * DAY_IN_SECONDS)));
	$wpdb->suppress_errors($suppress);
}

function r3d_stats_deactivate()
{
	wp_clear_scheduled_hook('r3d_stats_prune');
}

add_action('admin_init', 'r3d_stats_install');
add_action('wp_ajax_r3d_stats', 'r3d_stats_ajax');
add_action('wp_ajax_nopriv_r3d_stats', 'r3d_stats_ajax');
add_action('wp_ajax_r3d_stats_reset', 'r3d_stats_reset');
add_action('before_delete_post', 'r3d_stats_delete_book');
add_action('r3d_stats_prune', 'r3d_stats_prune');
register_deactivation_hook(REAL3D_FLIPBOOK_FILE, 'r3d_stats_deactivate');
